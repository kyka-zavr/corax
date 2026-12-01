# Менеджер моделей (в приложении)

Цель: добавлять провайдеров и модели **из UI**, без правки конфигов и без перезапуска.
Сегодня один DeepSeek — завтра пять провайдеров, локальные модели и свои эндпоинты.

## Сущности

### Provider

```jsonc
{
  "id": "deepseek",
  "name": "DeepSeek",
  "kind": "openai",              // openai | anthropic | ollama | llamacpp | mock
  "base_url": "https://api.deepseek.com",
  "auth": { "type": "bearer", "secret_ref": "deepseek" },
  "headers": {},
  "timeout_ms": 120000,
  "enabled": true
}
```

`secret_ref` — ссылка на ключ в DPAPI/Credential Manager. В БД и логах ключа нет никогда.

### Model

```jsonc
{
  "id": "deepseek-flash",
  "provider_id": "deepseek",
  "upstream": "deepseek-flash",
  "display": "DeepSeek V4.1 Flash",
  "context": 1000000,
  "max_output": 384000,
  "modalities": ["text", "image-in"],
  "tools": true, "json": true, "thinking": true,
  "censorship": "hard",          // hard | soft | none
  "cost_in": 0.30, "cost_out": 1.20,
  "speed": "fast",
  "tags": ["code", "vision", "general"],
  "verified": true
}
```

### Profile

Профиль — то, что видит агент и внешние клиенты (`Corax/code`, `Corax/raw`).

```jsonc
{
  "id": "code",
  "model_id": "deepseek-flash",
  "fallbacks": ["deepseek-v4-pro", "coder-14b-abl"],
  "params": { "temperature": 0.2, "max_tokens": 32000 },
  "system_patch": "Ты пишешь код. Сначала проверь, потом утверждай."
}
```

## Хранение

SQLite: `providers`, `models`, `profiles`, `provider_health`, `schema_version`.
Ключи — только `secret_ref`, сами значения в `%APPDATA%\Corax\secrets` (DPAPI).

## API (localhost, только для UI)

| Метод | Путь | Что делает |
|---|---|---|
| GET/POST | `/admin/providers` | список / добавить |
| PATCH/DELETE | `/admin/providers/{id}` | изменить / удалить |
| POST | `/admin/providers/{id}/test` | пинг + замер TTFT + проверка tool-calling |
| GET | `/admin/providers/{id}/models` | подтянуть список с upstream |
| POST | `/admin/models/import` | импорт выбранных моделей |
| GET/PUT | `/admin/profiles` | матрица профилей и фолбэков |
| GET | `/admin/health` | статус, латентность, ошибки |
| POST | `/admin/models/pull` | скачать локальную модель |

## UI: Настройки → Модели

1. **Провайдеры** — карточки со статусом (зелёный/жёлтый/красный), латентность, кнопка «Проверить».
2. **Добавить провайдера** — пресеты: DeepSeek, OpenAI, Anthropic, OpenRouter, Ollama, LM Studio,
   llama-swap, свой OpenAI-совместимый. Поля: base URL, ключ, заголовки.
   Кнопка «Получить модели» дергает `/v1/models` и заполняет список.
3. **Модели** — бейджи возможностей: vision, tools, thinking, json, **uncensored**, контекст, цена.
4. **Профили** — таблица: строка = профиль, колонка = основная модель + цепочка фолбэков
   (перетаскиванием). Тут же температура и лимит.
5. **Переключатель на сессию** — дропдаун в шапке чата: «быстро / тщательно / без цензуры».
6. **Импорт/экспорт** — JSON без ключей, чтобы переносить конфиг между машинами.
7. **Счётчик расходов** — по провайдеру и по профилю.

## Горячая перезагрузка

Роутер держит конфиг в памяти. Сохранение в UI → атомарная замена `Arc<Config>`.
Запросы в полёте доигрывают на старой версии, новые идут на новой. Перезапуск не нужен.

## Автообнаружение

При старте и по кнопке «Найти локальные» проверяем:

| Порт | Что |
|---|---|
| 11434 | Ollama |
| 5800 | llama-swap |
| 1234 | LM Studio |
| 8080 | vLLM |
| 8000 | произвольный OpenAI-совместимый |

`GET /v1/models` → список. Найденное показываем карточкой «найдено локально», не включаем молча.

## Проверка модели

Кнопка «Проверить» делает три вещи и сохраняет результат:

1. **Пинг** — короткий запрос, замер TTFT.
2. **Tool-calling** — запрос с dummy-инструментом, проверяем, что модель вернула `tool_calls`.
3. **JSON** — просим `{"ok":true}` в JSON-режиме.

Результат: `verified: true/false` + причина. Непроверенные модели в профили по умолчанию не ставим.

## Безопасность

- Ключи не покидают машину; UI их не показывает после сохранения (только «заменить»).
- Логи редактируют `Authorization`, `api_key`, `token`.
- URL провайдера — только `http(s)`; для не-localhost `http` показываем предупреждение.
- Экспорт конфига всегда без секретов.
- Удаление провайдера не удаляет ключ автоматически — отдельная кнопка «забыть ключ».

## Сид по умолчанию

При первом запуске:
- DeepSeek (`deepseek-flash`, `deepseek-v4-pro`) — если найден ключ;
- llama-swap (`coder-14b-abl`, `general-8b-abl`) — если порт 5800 отвечает;
- Ollama — если порт 11434 отвечает;
- профили: `chat`, `code`, `code-deep`, `fast`, `raw`, `vision`, `image`, `embed`.

## Этапы

- **Фаза 0:** таблицы, API, сид, проверка провайдера.
- **Фаза 5:** полноценный UI с карточками, drag-and-drop фолбэков, счётчиком расходов.
