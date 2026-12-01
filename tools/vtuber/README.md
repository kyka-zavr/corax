# 2D VTuber pipeline

Локальный аналог облачных «AI VTuber»-конструкторов. Генерация и слои — здесь,
риг — отдельно (Live2D Cubism / Inochi2D).

## Что нужно

- ComfyUI Desktop запущен: <http://127.0.0.1:8188>
- Чекпоинт `Illustrious-XL-v1.1.safetensors` в
  `C:\Users\creat\AppData\Local\Comfy-Desktop\ComfyUI-Shared\models\checkpoints`

## Генерация

```powershell
cd C:\C-Projects\Corax\tools\vtuber

node generate.cjs --slot base
node generate.cjs --slot three_quarter
node generate.cjs --slot happy
node generate.cjs --slot annoyed --seed 100
```

Слоты: `base`, `three_quarter`, `happy`, `annoyed`, `sad`, `surprised`,
`eyes_closed`, `mouth_a`, `mouth_i`, `mouth_u`.

Свой промпт:

```powershell
node generate.cjs --slot base --prompt "..." --width 832 --height 1216
```

Результаты ComfyUI пишет в
`C:\Users\creat\AppData\Local\Comfy-Desktop\ComfyUI-Shared\output\lenore\`.

Персонаж и негативный промпт — в `prompts.json` (поле `character`). Меняй его под
свой дизайн, а не под мой.

## Честное ограничение

Без IP-Adapter / ControlNet выражения будут слегка «уплывать» между кадрами.
Для первого прохода это нормально. Если нужна жёсткая консистентность:

1. Возьми удачный `base` как референс.
2. Поставь **IP-Adapter Plus** и **ControlNet OpenPose/Lineart** в ComfyUI.
3. Генерируй выражения через img2img/inpainting от базы, а не с нуля.

Скажи — добавлю workflow с IP-Adapter.

## Слои

Смотри `layers.md`: Krita + LayerDivider. Задача — разложить плоский арт на
`hair_back / body / clothes / face / eyes / mouth / brows`.

## Риг

Риг — твой. Формат ассетов и контракт состояний — в `body-2d.md`.
Когда будет первый набор PNG или Live2D-модель, делаю рендерер в Tauri.
