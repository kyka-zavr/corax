# Corax

**Домашний агент. Ворон, который живёт на твоём ПК.**

Думает, пишет код, видит экран, жмёт кнопки, помнит тебя. Не «чат в окне», а резидентный процесс
с мозгом, руками, глазами и памятью.

Персонаж — **Lenore**: ворона с характером, голосом и собственным мнением.
Она — лицо системы, он — сама система. См. [docs/10-naming.md](docs/10-naming.md) и
[persona/lenore.md](persona/lenore.md).

> **Статус:** фаза 0 — ядро шлюза работает: профили, стрим DeepSeek, health. Дальше — Tauri-окно
> и агентный цикл.

## Идея

Мозг и лицо разделены. Мозг (модельный шлюз + агентный цикл + инструменты + память) — наш и живёт
локально. Лицо (веб-UI, десктоп-пет, VRM-аватар, голос) — сменный клиент, который подключается
по HTTP. Поэтому SAP, AIRI, OpenClaw и opencode — не «основа, которую страшно трогать», а
взаимозаменяемые части.

Один Rust-процесс = ядро + оболочка (Tauri 2, системный WebView2). Снаружи только то, что не имеет
смысла писать самому: `opencode serve` для глубокого кодинга, `llama-swap` для локальных моделей,
ComfyUI для медиа.

## Как это выглядит

![Запуск](docs/assets/ui-splash.png)

![Настройки](docs/assets/ui-settings.png)

![Нативное окно](docs/assets/native-window.png)

![История после перезагрузки](docs/assets/ui-restored.png)

![Агент: подтверждение](docs/assets/ui-agent.png)

![Чат](docs/assets/ui-empty.png)

![Ответ](docs/assets/ui-answer.png)

## Документы

| Файл | О чём |
|---|---|
| [ROADMAP.md](ROADMAP.md) | актуальный статус, этапы и порядок работ |
| [docs/00-concept.md](docs/00-concept.md) | суть, четыре контракта, anti-goals |
| [docs/01-bases.md](docs/01-bases.md) | сравнение SAP / AIRI / AILIS / OpenClaw / Agent Zero |
| [docs/02-stack.md](docs/02-stack.md) | языки, топология процессов, что откуда берём |
| [docs/03-models.md](docs/03-models.md) | реестр моделей, роутинг, локальный флот, эскалатор |
| [docs/04-plan.md](docs/04-plan.md) | фазы 0–6, метрики, риски |
| [docs/05-skills.md](docs/05-skills.md) | формат скиллов, стартовый набор, магазин |
| [docs/06-polyglot.md](docs/06-polyglot.md) | матрица «модуль → технология» |
| [docs/07-toolbox.md](docs/07-toolbox.md) | spec-kit, context7, refero, cult-ui, бюджет инструментов |
| [docs/08-toolchain.md](docs/08-toolchain.md) | что установлено, почему, что сделать руками |
| [docs/09-model-manager.md](docs/09-model-manager.md) | добавление провайдеров и моделей из UI |
| [docs/10-naming.md](docs/10-naming.md) | Corax и Lenore: почему два имени |
| [docs/11-pet-bodies.md](docs/11-pet-bodies.md) | душа и тела: VRM, ASCII, оверлей, голос |
| [docs/12-visual-direction.md](docs/12-visual-direction.md) | монохромная готика, палитра, Blender → VRM |
| [docs/13-proactivity.md](docs/13-proactivity.md) | самостоятельные сообщения: триггеры, лимиты, контекст |
| [docs/14-nest.md](docs/14-nest.md) | гнездо: коллекция находок, контекст, увядание |
| [docs/15-personas.md](docs/15-personas.md) | карточки персонажей, режимы, импорт, безопасность |
| [docs/16-agent-loop.md](docs/16-agent-loop.md) | агентный цикл, инструменты, approvals, схема БД |
| [persona/lenore.md](persona/lenore.md) | характер, речь, внешность, границы персонажа |

## Быстрый старт

```powershell
# 1. Ключ DeepSeek (шифруется DPAPI, в git не попадает)
.\scripts\set-key.ps1 deepseek

# 2. Модели
.\scripts\models.ps1 list
.\scripts\models.ps1 pull all

# 3. Локальный модельный шлюз (OpenAI-совместимый, :5800)
#    Необязательно: при первом запросе к corax/raw приложение поднимет его само.
.\scripts\start-models.ps1

# 4. Скиллы (идемпотентно, sparse checkout + junction'ы)
.\scripts\install-skills.ps1

# 5. Окно Corax (Tauri) — ярлык Corax на рабочем столе или:
.\Corax.cmd
# dev-режим с логами:
.\scripts\dev-desktop.ps1

# 6. Шлюз Corax (:8787) — ключ расшифровывается в память процесса
.\scripts\dev.ps1

# 7. Агент-исследователь (только чтение: fs_read / fs_list / fs_grep)
cargo run -p corax-cli -- agent "Найди, где создаётся axum Router"

# 8. Агент с изменениями (каждый шаг подтверждается в терминале)
cargo run -p corax-cli -- agent --write "Создай note.txt с текстом hello"

# 9. Сессии
cargo run -p corax-cli -- sessions
cargo run -p corax-cli -- sessions new "Эксперимент"
```

### Что уже работает

```powershell
curl http://127.0.0.1:8787/health
curl http://127.0.0.1:8787/v1/models
```

Профили: `corax/chat`, `corax/code`, `corax/code-deep`, `corax/fast`, `corax/raw`.
Стриминг OpenAI-совместимый, `reasoning_content` проходит как есть.

## Структура

```
Corax\
  docs\              концепт и решения
  persona\           характер и речи Lenore
  scripts\           установка, ключи, модели
  runtime\           llama.cpp CUDA, конфиг llama-swap
  skills\            свои скиллы + _sources (sparse checkout)
  models\            GGUF
  tools\pet-preview\ стенд для VRM и ASCII
```

## Лицензия

MIT. Сторонние компоненты — в [THIRD_PARTY.md](THIRD_PARTY.md), каждый со своей лицензией.
