# Pipeline: референс → Live2D-ready

## Что автоматизируется, а что нет

| Этап | Кто делает | Статус |
|---|---|---|
| 1. Выбрать фронт, убрать фон, кроп | скрипт | ✅ `prepare.py` |
| 2. Разбить на части (волосы, лицо, глаза, рот, тело, одежда, перья) | SAM/GroundingDINO + чистка | ⏳ |
| 3. Залить промежутки под волосами и глазами | inpaint | ⏳ |
| 4. Эмоции и рты (happy/angry/sad/surprised, a/i/u) | inpaint/IP-Adapter | ⏳ |
| 5. Собрать PSD с именованными слоями + `parts.json` | скрипт | ⏳ |
| 6. Риг в Live2D Cubism (меши, деформеры, параметры, физика) | **ты** | — |
| 7. Экспорт `.moc3` → VTube Studio | ты | — |

VTube Studio принимает только Live2D-модель. Автоматического рига в `.moc3`
локально нет, поэтому этап 6 — руками. Всё до него автоматизируем.

## Уже сделано

```powershell
cd C:\C-Projects\Corax\tools\vtuber
py prepare.py --dir C:\C-Projects\Lenore\references\first
```

Выход:

```
C:\C-Projects\Lenore\work\first\
  front_clean.png   456×975, прозрачный фон
  front_mask.png    маска силуэта
```

Метод — flood fill от краёв, поэтому светлая кожа внутри силуэта не стирается.
Тень под ступнями осталась: удали в Krita или скажи — сделаю отдельный проход.

## Этап 2: разбивка на части

Нужны в ComfyUI:

- **ComfyUI-Impact-Pack** — SAM, детекторы.
- **SAM 2** или SAM ViT-H.
- **GroundingDINO** — текстовые маски («hair», «face», «eye», «shirt», «feather»).

Пайплайн:

```
front_clean.png
  → GroundingDINO по частям
  → SAM по боксам
  → mask_<part>.png
  → вырезать часть + залить дырки inpaint
  → parts/<part>.png
```

Части:

```
hair_back, hair_front, face, eye_L, eye_R, brow_L, brow_R,
mouth, body, clothes_top, clothes_bottom, feathers
```

Честно: у монохромного арта волосы, одежда и перья близки по цвету, поэтому
SAM может склеить перья с рукавом. Автоматика даст 70–80%, остальное — Krita.

## Этап 3: промежутки

Для Live2D части должны перекрываться. Под волосами и глазами нужно дорисовать
кожу, иначе при деформации будут дыры. Делается inpaint-ом в ComfyUI по маске.

## Этап 4: эмоции и рты

Из нейтрального лица:

- happy, angry, sad, surprised, annoyed;
- глаза открыты/закрыты;
- рты `a`, `i`, `u` (и `e`, `o` по желанию).

Лучший способ — inpaint только области глаз/рта/бровей, а не генерить лицо заново.
Для консистентности — IP-Adapter от `front_clean.png`.

## Этап 5: PSD

Собираем `front.psd` с именованными слоями и `parts.json`:

```json
{
  "canvas": [456, 975],
  "anchor": [0.5, 1.0],
  "layers": [
    { "name": "hair_back", "file": "parts/hair_back.png", "z": 0 },
    { "name": "body", "file": "parts/body.png", "z": 1 },
    { "name": "clothes_top", "file": "parts/clothes_top.png", "z": 2 },
    { "name": "clothes_bottom", "file": "parts/clothes_bottom.png", "z": 2 },
    { "name": "face", "file": "parts/face.png", "z": 3 },
    { "name": "eye_L", "file": "parts/eye_L.png", "z": 4 },
    { "name": "eye_R", "file": "parts/eye_R.png", "z": 4 },
    { "name": "mouth", "file": "parts/mouth.png", "z": 5 },
    { "name": "hair_front", "file": "parts/hair_front.png", "z": 6 }
  ]
}
```

PSD собирается через `pytoshop` (Python) или Krita. Cubism импортирует PSD и
сохраняет имена слоёв — это экономит время на риге.

## Этап 6: риг (ты)

Импорт PSD в Cubism:

1. Сетки: тело, лицо, волосы.
2. Деформеры: голова, тело, руки.
3. Параметры: `ParamAngleX/Y/Z`, `ParamEyeLOpen`, `ParamMouthOpenY`,
   `ParamMouthForm`, `ParamBrowLY`, `ParamBreath`.
4. Физика: волосы, перья.
5. Экспорт `.moc3` + `model3.json` + текстуры.
6. VTube Studio → загрузить модель.

## Что нужно поставить

- ComfyUI: **Impact Pack**, **SAM 2**, **GroundingDINO**, **IP-Adapter Plus**.
- Python: `pytoshop` (сборка PSD).
- Krita — чистка масок и тени.

Скажи «ставь» — начну с ComfyUI-нод и первого прохода разбивки.
