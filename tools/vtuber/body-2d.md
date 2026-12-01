# body-2d: контракт 2D-тела

Один и тот же контракт состояний, что у VRM. Меняется только рендерер.
Состояния: `idle`, `listen`, `think`, `work`, `speak`, `wait`, `happy`,
`annoyed`, `sleep`.

## Вариант A: PNGTuber

Манифест рядом с ассетами:

```json
{
  "id": "lenore-2d",
  "canvas": [1024, 1024],
  "anchor": [0.5, 1.0],
  "scale": 0.9,
  "layers": {
    "hair_back": "hair_back.png",
    "body": "body.png",
    "clothes": "clothes.png",
    "face": "face.png",
    "eyes_open": "eyes_open.png",
    "eyes_closed": "eyes_closed.png",
    "brows_neutral": "brows_neutral.png",
    "brows_angry": "brows_angry.png",
    "mouth_closed": "mouth_closed.png",
    "mouth_a": "mouth_a.png",
    "mouth_i": "mouth_i.png",
    "mouth_u": "mouth_u.png"
  },
  "states": {
    "idle":    { "eyes": "open",   "mouth": "closed", "brows": "neutral" },
    "listen":  { "eyes": "open",   "mouth": "closed", "brows": "neutral", "tilt": 0.06 },
    "think":   { "eyes": "open",   "mouth": "closed", "brows": "neutral", "tilt": -0.05 },
    "work":    { "eyes": "open",   "mouth": "closed", "brows": "neutral" },
    "speak":   { "eyes": "open",   "mouth": "amplitude", "brows": "neutral" },
    "wait":    { "eyes": "open",   "mouth": "closed", "brows": "neutral" },
    "happy":   { "eyes": "closed", "mouth": "closed", "brows": "neutral" },
    "annoyed": { "eyes": "open",   "mouth": "closed", "brows": "angry" },
    "sleep":   { "eyes": "closed", "mouth": "closed", "brows": "neutral" }
  }
}
```

Правила рендера:

- Порядок слоёв: `hair_back → body → clothes → face → brows → eyes → mouth`.
- Моргание: `eyes_open → eyes_closed` на 100–140 мс каждые 3–6 секунд.
- Речь: `mouth` выбирается по амплитуде TTS (`a/i/u`), при нуле — `mouth_closed`.
- Дыхание: сдвиг всего тела на 1–3 px по синусу.
- Эмоции: `happy` — закрытые глаза + лёгкий наклон; `annoyed` — брови.
- Якорь — ступни внизу по центру, чтобы окно не «прыгало».

## Вариант B: Live2D

Вместо манифеста — `model3.json` + `moc3` из Cubism. Рендерер:
`pixi-live2d-display` в прозрачном окне Tauri.

Маппинг состояний на параметры:

| Состояние | Параметры |
|---|---|
| `idle` | `ParamAngleX/Y/Z` мягко, `ParamBreath` |
| `listen` | `ParamAngleZ = 0.1`, `ParamEyeLOpen = 1` |
| `think` | `ParamAngleY = -0.2`, `ParamEyeBallY = -0.3` |
| `work` | `ParamAngleX = 0.25`, `ParamBodyAngleX` |
| `speak` | `ParamMouthOpenY` по амплитуде, `ParamMouthForm` |
| `wait` | `ParamAngleX = 0`, взгляд в камеру |
| `happy` | `ParamEyeLOpen = 0.3`, `ParamMouthForm = 1` |
| `annoyed` | `ParamBrowLY = -1`, `ParamEyeLOpen = 0.6` |
| `sleep` | `ParamEyeLOpen = 0`, `ParamBreath` медленный |

## Что нужно от тебя

- PNG-набор по манифесту **или** Live2D-модель.
- Прозрачный фон, одинаковый холст, ступни в одной точке.
- Для Live2D — параметры из таблицы выше (или скажи, какие есть; подгоним).

## Что сделаю я

- Окно пета в Tauri: прозрачное, always-on-top, перетаскивание, прилипание к краям.
- Рендерер PNGTuber или Live2D.
- Подписка на состояние агента, моргание, рот от TTS.
- Пресеты позиций и масштаба.
