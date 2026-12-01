# Тулчейн: что установлено и почему

Обновлено: 2026-12-01. Всё ставилось через winget / npm / rustup, воспроизводимо.

## Установлено

| Инструмент | Версия | Путь | Зачем |
|---|---|---|---|
| Node.js | 24.22.0 | `C:\Program Files\nodejs` | opencode, MCP, сборка UI |
| Rust / cargo | 1.100.1 | `%USERPROFILE%\.cargo` | ядро Corax |
| rust-analyzer | 1.100.1 | `%USERPROFILE%\.cargo\bin` | LSP для Rust |
| Python | 3.15.0 | `C:\Python315` | утилиты; для ML поставим 3.13 через uv |
| uv / uvx | 0.13.10 | `%LOCALAPPDATA%\Microsoft\WinGet\Links` | быстрый Python-рантайм, spec-kit |
| Git | 2.56.0 | `C:\Program Files\Git` | версии, worktrees |
| GitHub CLI (`gh`) | — | `C:\Program Files\GitHub CLI` | PR, issues, API |
| ripgrep (`rg`) | 16.0.0 | WinGet Links | поиск, repo-map |
| jq | 1.8.2 | WinGet Links | JSON в скриптах |
| ffmpeg | — | WinGet Links | аудио/видео |
| llama.cpp (Vulkan) | b12887 | WinGet Links | системный фолбэк |
| **llama.cpp (CUDA)** | b12887 | `Corax\runtime\llama-cpp-cuda` | основной инференс на 3060 |
| **llama-swap** | v278 | WinGet Links | один endpoint, смена моделей по VRAM |
| Ollama | 0.40.19 | `%LOCALAPPDATA%\Programs\Ollama` | удобное скачивание моделей |
| context7 MCP | 4.9.2 | npm global | актуальные доки библиотек |
| TypeScript | 7.0.2 | npm global | UI и tsserver |
| typescript-language-server | 6.1.0 | npm global | LSP для TS |
| pyright | 1.1.414 | npm global | LSP для Python |
| huggingface `hf` | 2.5.0 | `%USERPROFILE%\.local\bin` | управление GGUF |

## Решения и почему

### Vulkan vs CUDA

Про игры ты прав: там Vulkan часто проигрывает, потому что реализация в конкретном движке кривая.
Но в инференсе сравниваются не «игры», а бэкенды llama.cpp:

| Бэкенд | Кому | Скорость на 3060 |
|---|---|---|
| **CUDA** | NVIDIA | максимум, FlashAttention, лучшая работа с KV |
| Vulkan | AMD/Intel, фолбэк | рабочее, но медленнее |
| ROCm | AMD (Linux в основном) | не наш случай |
| CPU | аварийно | очень медленно |

Поэтому: **CUDA-сборка в `runtime\llama-cpp-cuda` — основная**, Vulkan остался системным пакетом
на случай, если CUDA-сборка не заведётся после обновления драйвера.

### Ollama vs llama.cpp vs llama-swap

Не «или», а три роли:

- **llama.cpp** — максимальная скорость и контроль: свои кванты, FlashAttention, квантованный KV-кэш,
  `--jinja` для tool calling. Основная лошадка.
- **llama-swap** — один OpenAI-совместимый endpoint на `:5800`, который держит **одну** большую модель
  в VRAM и меняет её по запросу. Это и есть планировщик VRAM.
- **Ollama** — удобный менеджер моделей и запасной сервер. Полезен, когда нужно быстро что-то
  скачать или когда инструмент умеет только Ollama API. Не в горячем пути.

Почему не только Ollama: он добавляет свой демон, свой стор и меньше контроля над флагами.
Почему не только llama.cpp: руками качать GGUF и держать порты — быстро надоедает.
Связка закрывает оба минуса.

### GitHub Desktop vs gh

Агенту нужен `gh`: он скриптуется, отдаёт JSON, работает в неинтерактивной сессии.
GitHub Desktop — GUI для человека, агенту он ничего не даёт. Если хочешь его для себя —
`winget install GitHub.GitHubDesktop`, на Corax это не влияет.

### uv vs pip

`uv` в 10–100 раз быстрее и умеет изолированные окружения под конкретную версию Python.
Им ставим spec-kit (`uvx`) и будущие ML-утилиты. Системный Python 3.15 не трогаем.

---

## Модели

| Файл | Модель | Размер | Роль |
|---|---|---|---|
| `models\coder-14b-abl-Q4_K_M.gguf` | Qwen2.5-Coder-14B-abliterated | ~9 ГБ | код без цензуры, `raw` |
| `models\general-8b-abl-Q4_K_M.gguf` | Llama-3.1-8B-abliterated | ~4.9 ГБ | эскалатор, свободный чат |

Конфиг: `runtime\llama-swap\config.yaml`
- `coder-14b-abl` — ctx 16k, KV q8, FlashAttention, `--jinja`.
- `general-8b-abl` — ctx 32k, те же флаги.
- `ttl: 900` — простаивающая модель выгружается через 15 минут.

Команды:

```powershell
.\scripts\models.ps1 list
.\scripts\models.ps1 pull all
.\scripts\models.ps1 status
llama-swap --config .\runtime\llama-swap\config.yaml
```

Проверка: `curl http://127.0.0.1:5800/v1/models`

---

## Скиллы

29 скиллов подключены в `%USERPROFILE%\.config\opencode\skills` через junction'ы.
Источник — `Corax\skills\_sources` (sparse checkout, 44 МБ вместо ~400 МБ репозиториев).

| Источник | Лицензия | Скиллов | Что даёт |
|---|---|---|---|
| obra/superpowers | MIT | 15 | TDD, планы, ревью, отладка, субагенты |
| affaan-m/ECC | MIT | 8 | аудит агента, безопасность, eval, onboarding, API |
| Nutlope/hallmark | MIT | 1 | анти-AI-slop дизайн |
| Leonxlnx/taste-skill | MIT | 1 | вкус, арт-дирекшн, проверка в браузере |
| JuliusBrussee/caveman | Apache-2.0 | 3 | экономия токенов |
| github/spec-kit | MIT | 1 (наш) | спецификация → план → задачи → код |

Обновление:

```powershell
.\scripts\install-skills.ps1 -Force
```

Добавить новый скилл: положить `SKILL.md` в `Corax\skills\<name>` и сделать junction
в `%USERPROFILE%\.config\opencode\skills\<name>` (это же будет делать магазин в Corax).

---

## MCP

`context7` подключён глобально в `%USERPROFILE%\.config\opencode\opencode.jsonc`.
Проверено handshake: сервер отвечает, протокол `2025-06-18`, инструменты
`resolve-library-id` и `query-docs`.

Правило: не больше 5 активных MCP, остальные — по сессии.

---

## Что нужно сделать тебе (2 минуты)

1. **DeepSeek API key** — запусти и вставь ключ, он зашифруется через DPAPI:
   ```powershell
   cd <repo>
   .\scripts\set-key.ps1 deepseek
   .\scripts\get-key.ps1 deepseek
   ```
2. **Context7 key (опционально)** — без него работает с лимитами:
   ```powershell
   .\scripts\set-key.ps1 context7
   ```
3. **Перезапусти терминал** после winget-установок, чтобы PATH подхватился везде.

## Если что-то не завелось

| Симптом | Что делать |
|---|---|
| `llama-server` не видит GPU | проверить `runtime\llama-cpp-cuda\llama-server.exe --list-devices` |
| CUDA-сборка падает | переключиться на Vulkan: `llama-server` из WinGet Links |
| `uv` не найден | `winget install astral-sh.uv`, перезапустить терминал |
| context7 не подключается | `npx -y @upstash/context7-mcp` вручную, смотреть ошибку |
| скиллы не видны | проверить junction'ы: `Get-ChildItem ~\.config\opencode\skills \| Where-Object LinkType` |
| модель качается медленно | `hf download bartowski/...` с `--resume`, либо Ollama как альтернатива |
