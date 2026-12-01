# Полиглот-стек: что на чём и почему

## Правило

**Rust — позвоночник. Всё остальное — листья на протоколе.**

Каждый лист (opencode, Ollama, ComfyUI, ffmpeg) общается по HTTP/stdio, живёт в своём процессе,
падает независимо и заменяется без пересборки ядра. Мы не тащим второй рантайм «на всякий случай»:
каждый новый язык — это упаковка, RAM, поверхность крашей и ещё один ноль в сложности.

Исключение — C/C++: не пишем на них, а линкуем как библиотеки (whisper.cpp, ffmpeg, SQLite).

---

## Матрица

| Модуль | Технология | Как встроен | Почему именно это |
|---|---|---|---|
| Ядро, агентный цикл | **Rust + tokio** | in-process | нет GC-пауз, один бинарь, предсказуемая латентность |
| HTTP / SSE | `axum` + `reqwest` | in-process | стриминг без прослоек |
| БД / память | SQLite WAL (`rusqlite`) | in-process | ноль зависимостей, FTS5 |
| Repo-map | `ignore` + `tree-sitter` + `grep-searcher` | in-process | это движок ripgrep, быстрее любого парсера на скриптах |
| LSP-клиент | `async-lsp` + `lsp-types` | in-process | диагностика и переходы вместо угадывания |
| Экран | Windows Graphics Capture (DXGI) / `xcap` | in-process | 60 fps, без BitBlt-костылей |
| Ввод | `SendInput` (`enigo` / `windows`) | in-process | минимальная латентность клика |
| UI Automation | `uiautomation` crate | in-process | структурное управление окнами |
| OCR | `Windows.Media.Ocr` + RapidOCR (ONNX) | in-process | встроенный в Windows, без моделей и зависимостей |
| STT | `whisper-rs` (whisper.cpp) + Silero VAD (`ort`) | worker-поток | GPU/CPU, стриминговые партиалы |
| STT для русского | **GigaAM** (ONNX, `ort`) | worker-поток | заметно лучше Whisper на русском |
| TTS | трейт + провайдеры: **Silero** (RU), **Piper**, **Edge-TTS**, **ElevenLabs**, **XTTS** | провайдер | скорость/качество/клонирование — на выбор |
| Эмбеддинги | `fastembed` (ONNX) или bge-m3 через Ollama | in-process | RAG без сети |
| Зрение | qwen2.5-vl через Ollama / DeepSeek vision | HTTP | качество, не тащим веса в бинарь |
| UI / лицо | **React + TypeScript + Vite**, `three-vrm`, WebGPU | WebView2 | VRM и анимации — только web |
| Код-движок | **opencode serve** (Node) | HTTP | уже умеет plan/act/diff/субагентов |
| Браузер | CDP (`chromiumoxide`) | in-process | быстрее Playwright, без Node |
| Картинки / видео | **ComfyUI** (Python) | HTTP | вся экосистема моделей там |
| Медиа-пайплайн | `ffmpeg` | бинарь | стандарт |
| CLI | тот же Rust-крейт (`clap`) | in-process | один код для GUI и CLI |
| Инсталлятор | Tauri (NSIS/WiX) | — | нативно, без Electron |

---

## Почему не C#, C++, Go, Zig

- **C#** — отличный Windows-стек (WinUI, UIA), но тянет .NET-рантайм и делит проект на два мира.
  Rust закрывает те же API нативно. Вернулись бы, только если нужен WinUI-интерфейс.
- **C++** — используем как библиотеки (whisper.cpp, ffmpeg). Писать на нём агентный цикл = ловить
  use-after-free вместо багов логики.
- **Go** — прекрасен для сетевых сервисов, слаб для UI и низкоуровневого ввода. Выигрыша над Rust нет.
- **Python** — только если конкретная ML-библиотека не имеет биндинга. Запускается изолированно
  через `uv`, не участвует в горячем пути.

---

## Бюджет VRAM (12 ГБ) — это главное ограничение

| Что | VRAM | Когда |
|---|---|---|
| LLM 14B q4 | ~9 ГБ | активная кодовая задача |
| LLM 8B q4 | ~5 ГБ | эскалатор / быстрый чат |
| STT Whisper medium | ~1.5 ГБ | только во время речи |
| STT Whisper small | ~0.7 ГБ | команды, всегда дёшево |
| TTS Silero | ~0.3 ГБ | всегда |
| Vision 7B | ~6 ГБ | по запросу, выгружает LLM |
| SDXL / Flux fp8 | ~7–8 ГБ | по запросу |

**Правило: одна большая модель за раз.** Планировщик VRAM:
- LLM и Vision не живут одновременно — vision выгружает LLM и грузится обратно после.
- STT small + TTS всегда в памяти (1 ГБ) — они нужны мгновенно.
- Медиа-генерация выгружает всё.

Без этого правила 12 ГБ превращаются в swap и «почему всё тормозит».

---

## Латентность: бюджеты

| Событие | Цель |
|---|---|
| Первый партиал STT | < 300 мс |
| Первый звук TTS (локально) | < 250 мс |
| Первый звук TTS (Edge) | < 800 мс |
| Выполнение локальной команды | < 50 мс |
| TTFT DeepSeek (прогретый префикс) | < 800 мс |
| Клик мышью от решения | < 20 мс |

Аудио-петля: `cpal` захват 16 кГц моно → VAD → ring buffer → STT стримом → агент →
TTS стримом → `cpal` воспроизведение. Barge-in: VAD во время речи агента глушит TTS и
перехватывает микрофон.

---

## Кастомизируемые модули = трейты

```rust
#[async_trait]
trait SttProvider {
    async fn stream(&self, audio: AudioStream) -> impl Stream<Item = Transcript>;
}

#[async_trait]
trait TtsProvider {
    async fn speak(&self, text: &str) -> impl Stream<Item = AudioChunk>;
}

#[async_trait]
trait VisionProvider { async fn describe(&self, image: Frame) -> Description; }
```

Реализация выбирается в конфиге. Хочешь другой STT — ставишь другую реализацию трейта,
ядро не меняется. Это и есть «кастомизируемый модуль», а не «поменяли константу».

---

## Итог одной строкой

**Rust** для всего, что касается скорости, ОС и памяти. **TypeScript** для лица и VRM.
**C/C++** как библиотеки. **Python** — только изолированно для ML-экзотики.
**Node** — только внутри opencode. Всё остальное — внешние сервисы по HTTP.
