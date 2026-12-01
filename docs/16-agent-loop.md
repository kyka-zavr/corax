# Агентный цикл и инструменты

> **Статус v0:** `corax agent [--write]` умеет читать, писать, патчить и запускать shell.
> Без `--write` — только чтение. С `--write` каждое изменение и команда подтверждается в терминале.
>
> **HTTP-агент:** `POST /agent/run` (SSE) и `POST /agent/approve/{id}`. События:
> `tool_call`, `tool_result`, `approval_required`, `answer`, `error`. `POST /agent/cancel`
> ставит флаг отмены и отклоняет pending approvals. Проверено: read-only и запись
> с подтверждением.
>
> **UI:** режим «Агент» — папка, тумблер изменений, карточки tool-call, кнопки
> «Разрешить / Отклонить». Проверено в браузере: 9 tool-карточек, запись после approval.
>
> **Сессии:** SQLite `%APPDATA%\Corax\corax.db` (WAL, foreign keys). Эндпоинты
> `POST/GET /sessions` и `GET/POST /sessions/{id}/messages`, CLI `corax sessions`.
> Если в запросе к `/v1/chat/completions` есть `session_id`, ход сохраняется автоматически,
> включая стрим (запись на `[DONE]`). UI читает историю из SQLite, переключает разговоры
> и даёт сессии заголовок по первому сообщению.

## Цель

Превратить чат в действия: Corax читает, правит, запускает, проверяет — и показывает, что сделал.
Пока этого нет, он умеет только говорить.

## Цикл

```
plan → act(tool) → observe → (repair) → verify → done
```

- **plan** — модель решает, нужен ли инструмент. Если нет — обычный ответ.
- **act** — вызов инструмента, один или несколько параллельно.
- **observe** — результат, усечённый до лимита, с пометкой, если обрезан.
- **repair** — если инструмент упал, модель видит ошибку и пробует иначе.
- **verify** — для кода: тесты/typecheck. Без зелёного результата задача не закрыта.
- **done** — финальный ответ + артефакты.

Лимиты: 20 шагов, 120k токенов, 10 минут на задачу. При превышении — остановка с отчётом,
а не бесконечный цикл.

## События (SSE, один формат для UI и клиентов)

```jsonc
{ "seq": 42, "ts": 1796135329, "type": "tool.call", "payload": { ... } }
```

| Тип | Когда |
|---|---|
| `turn.start` | начало хода |
| `token` | токен ответа |
| `reasoning` | размышления |
| `plan` | короткий план перед действиями |
| `tool.call` | вызов инструмента |
| `tool.result` | результат |
| `approval.required` | нужно разрешение |
| `approval.resolved` | разрешено/отклонено |
| `diff` | изменённые файлы |
| `test` | результат проверки |
| `turn.end` | конец хода |
| `error` | ошибка |

`seq` монотонный. UI может переподключиться и доиграть с последнего `seq`.

## Инструменты v1

| Инструмент | Риск | По умолчанию |
|---|---|---|
| `fs.read` | чтение | allow |
| `fs.list` | чтение | allow |
| `fs.grep` | чтение | allow |
| `fs.write` | запись | ask |
| `fs.patch` | запись | ask |
| `shell.run` | выполнение | ask |
| `sysinfo` | чтение | allow |
| `clipboard.read` | чтение | ask |
| `clipboard.write` | запись | ask |

Позже: `screen.capture`, `input.*`, `browser.*`, `nest.*`, `code_task`, `model_generate`.

### Схемы

```jsonc
// fs.read
{ "path": "src/main.rs", "start": 1, "end": 200 }

// fs.list
{ "path": "src", "depth": 2 }

// fs.grep
{ "query": "fn main", "glob": "*.rs", "max_results": 50 }

// fs.write
{ "path": "src/main.rs", "content": "...", "create_dirs": true }

// fs.patch
{ "path": "src/main.rs", "old": "fn main() {}", "new": "fn main() { run(); }" }

// shell.run
{ "command": "cargo test", "cwd": "C:\\proj", "timeout_ms": 120000 }
```

`fs.patch` — точная замена уникального фрагмента. Если фрагмент не найден или найден дважды —
ошибка, а не « примерное» применение. Для больших правок — unified diff отдельным инструментом.

## Approvals

Каждый вызов с риском `ask` останавливает цикл и ждёт решения.

```jsonc
{
  "id": "apr_01",
  "tool": "shell.run",
  "args": { "command": "cargo test" },
  "risk": "execute",
  "reason": "Проверить, что правка не сломала тесты",
  "scope": ["once", "session", "always"]
}
```

UI показывает: инструмент, аргументы, причину, кнопки **Разрешить / Разрешить на сессию / Отклонить**.
Таймаут 10 минут → отказ. Отказ возвращается модели как результат, она не пытается обойти.

Правила:

- `always` — только для конкретного инструмента и конкретного проекта.
- Удаление файлов, `git push`, установка пакетов — всегда `once`, без «навсегда».
- Kill-switch (`Ctrl+Alt+Esc`) отменяет текущий ход и все ожидающие approvals.

## Сессии в SQLite

```sql
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  title TEXT,
  mode TEXT,
  persona TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,          -- user|assistant|tool|system
  origin TEXT,                 -- chat|proactive|tool
  content TEXT NOT NULL,
  meta TEXT,                   -- JSON: reason, trigger, model
  created_at INTEGER NOT NULL
);

CREATE TABLE events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE tool_calls (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  tool TEXT NOT NULL,
  args TEXT NOT NULL,
  result TEXT,
  status TEXT NOT NULL,        -- pending|ok|error|denied
  started_at INTEGER,
  finished_at INTEGER
);

CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  tool_call_id TEXT NOT NULL,
  status TEXT NOT NULL,        -- pending|allowed|denied|expired
  scope TEXT,
  resolved_at INTEGER
);
```

WAL, prepared statements. История не уезжает в облако.

## Сборка контекста

```
policy (безопасность, инструменты)
  + карточка персонажа
  + режим (тон, каналы, политика тулов)
  + память и гнездо (топ-3)
  + последние N сообщений
  + результаты тулов (усечённые)
```

Ограничения: результат тула — не больше 8k токенов, иначе суммаризация с пометкой.
Старые сообщения — скользящее окно + сводка.

## Ошибки

- Инструмент упал → результат `error` с кодом и текстом; модель решает, повторять или нет.
- Один и тот же вызов дважды с той же ошибкой → стоп, отчёт пользователю.
- Модель вернула невалидный tool call → один repair-запрос, потом стоп.
- Отмена пользователем → `turn.end` с `cancelled: true`.

## Безопасность

- Инструменты не получают секреты и не читают `%APPDATA%\Corax\secrets`.
- Shell запускается с ограниченным таймаутом и без интерактивного ввода.
- Пути нормализуются; выход за пределы рабочей папки — отдельный approval.
- Всё с побочным эффектом — в audit-log.
- Карточка персонажа не может отключить approvals.

## Критерии готовности

1. «Найди, где обрабатывается X, поправь и прогони тесты» на тестовом репозитории.
2. Тесты зелёные, diff показан, каждое действие в audit-log.
3. Отмена посреди выполнения оставляет систему в консистентном состоянии.
4. Отказ в approval не ломает ход: модель получает «denied» и предлагает альтернативу.
5. Повторный запуск после падения продолжает сессию с последнего события.

## Порядок реализации

1. SQLite + сессии + сообщения (без тулов).
2. `fs.read/list/grep` + SSE события.
3. `fs.write/patch` + diff + approvals.
4. `shell.run` + тесты + audit.
5. Память и гнездо.
6. Проактивность.
