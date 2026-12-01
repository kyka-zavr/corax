# Модельный слой: реестр, роутинг, локальный флот

## Факты по DeepSeek (на 2026-12-01)

| Модель | Контекст | Vision | Tools | JSON | Thinking |
|---|---|---|---|---|---|
| `deepseek-flash` (V4.1-Flash) | 1M | ✅ | ✅ | ✅ | вкл. по умолчанию |
| `deepseek-v4-pro` | 1M | ❌ | ✅ | ✅ | ✅ |

Цена (за 1M токенов, peak): вход cache miss $0.30, **cache hit $0.006**, выход $1.20.
То есть кэш-хит в 50 раз дешевле. Это главный рычаг и по цене, и по скорости.

Отсюда правило: **стабильный префикс** (операторский system + схемы тулов) — в начале,
изменчивое (история, файлы) — в конце. Ничего не переставляем между ходами.

---

## Реестр моделей

Каждая модель описывается возможностями, а не именем:

```jsonc
{
  "id": "deepseek-flash",
  "provider": "deepseek",
  "modalities": ["text", "image-in"],
  "context": 1000000,
  "tools": true, "json": true, "thinking": true,
  "censorship": "hard",          // hard | soft | none
  "speed": "fast", "cost": "low",
  "tags": ["code", "vision", "general"]
}
```

Локальные:

```jsonc
{
  "id": "qwen2.5-coder-14b-abliterated",
  "provider": "ollama",
  "modalities": ["text"],
  "context": 32768,
  "tools": true,
  "censorship": "none",
  "speed": "medium", "cost": "free",
  "tags": ["code", "uncensored", "offline"]
}
```

Роутер выбирает модель по **политике задачи**, а не по хардкоду:

| Политика | Основная | Фолбэк |
|---|---|---|
| `chat` | deepseek-flash (non-thinking) | локальная general |
| `code.fast` | deepseek-flash | локальный coder |
| `code.deep` | deepseek-flash (thinking) | deepseek-v4-pro |
| `uncensored` | локальный general-abliterated | локальный coder-abliterated |
| `vision` | deepseek-flash | qwen2.5-vl |
| `image` | локальный SDXL/Flux | — |
| `video` | локальный LTX/Wan | облако |
| `embed` | локальный bge-m3 | — |

---

## Два способа использовать локальные модели (как ты и просил)

### 1. Как инструменты

Агент видит их как обычные тулы:

- `local_llm(prompt, model?)` — свободный ответ без фильтров.
- `image_generate(prompt, size, style)` — ComfyUI.
- `video_generate(prompt, seconds)` — LTX/Wan (позже).
- `vision_describe(image)` — локальная VL.
- `transcribe(audio)` / `tts(text)`.

DeepSeek остаётся оркестратором: он решает, когда позвать «свободную» модель, и получает
результат как данные. Просто, прозрачно, всё в audit-log.

### 2. Как автоматический эскалатор

Если провайдер вернул отказ или `finish_reason=content_filter`:

```
DeepSeek → отказ → тот же запрос на модель с censorship:"none" → ответ пользователю
```

Это **не** джейлбрейк-промпт и не «переписывание запроса» — это просто другая модель,
у которой нет направления отказа. Стабильно, без деградации качества, без гонки с фильтром.

Комбинируем: эскалатор закрывает «упёрся», тулы закрывают «нужна другая модальность».

**Чего не делаем:** детекторы отказа с автопереписыванием промпта, «ролевые» костыли,
инъекции в системный промпт. Это ломает качество и через месяц перестаёт работать.

---

## Локальный флот под RTX 3060 12 ГБ / 16 ГБ RAM

Правило: **одна большая модель за раз**. Ollama с `keep_alive` 5–10 мин, остальные выгружаются.

| Роль | Модель | Размер q4 | Когда |
|---|---|---|---|
| Кодер без цензуры | `qwen2.5-coder-14b-abliterated` | ~9 ГБ | `raw`, оффлайн-код |
| General без цензуры | `llama-3.1-8b-abliterated` (или qwen2.5-14b) | ~5 ГБ | эскалатор, NSFW, свободный чат |
| Зрение | `qwen2.5-vl:7b` или `moondream2` | ~6 ГБ / 2 ГБ | скриншоты, картинки |
| Картинки | SDXL / Flux.1-schnell (fp8) | ~7–8 ГБ | `image_generate` |
| Видео | LTX-Video 2B / Wan2.1 1.3B | ~6–8 ГБ | позже, короткие клипы |
| Эмбеддинги | `bge-m3` | ~1 ГБ | память, RAG |

Что важно:

- 14B q4 на 3060 идёт примерно 20–35 tok/s — для кода терпимо, для чата нормально.
- 8B — 60–90 tok/s, поэтому эскалатор лучше держать на 8B.
- Видео локально — только короткие клипы низкого разрешения; иначе облако.
- Всё это **опционально**: без Ollama система работает на DeepSeek, просто без `raw`.

---

## Профили, которые увидит любой клиент

`GET /v1/models` отдаёт:

```
Corax/chat        Corax/code        Corax/code-deep
Corax/raw         Corax/vision      Corax/image
Corax/fast        Corax/embed
```

SAP, AIRI, opencode, Cline, Aider, SillyTavern наводятся на `http://127.0.0.1:8787/v1`
и получают один и тот же набор ключей, фолбэков, логов и политик.
