# Персоны и режимы

## Два слоя

| Слой | Что задаёт | Можно ли заменить |
|---|---|---|
| **Карточка** | кто она: характер, речь, голос, лицо | да, целиком |
| **Режим** | как она ведёт себя сейчас: тон, болтливость, инструменты, каналы | да, оверлеем или сменой карточки |

Карточка — это данные, не код. Режим — это контекст. Вместе они дают то, что нужно:
в личном чате Ленора может быть живой, а в кодовом режиме — сухой оператор.

## Схема карточки (v1)

```jsonc
{
  "schema": 1,
  "id": "lenore",
  "name": "Lenore",
  "version": "1.0.0",
  "author": "corax",
  "builtin": true,
  "description": "Ворона-фамильяр. Говорит прямо, приносит полезное.",
  "tags": ["gothic", "raven", "familiar"],

  "persona": {
    "archetype": "familiar",          // familiar | operator | archivist | caretaker | rival | custom
    "relationship": "chose you",
    "origin": "mystery",              // mystery | ai | game
    "traits": ["direct", "observant", "dry", "loyal"],
    "values": ["honesty", "competence", "loyalty"],
    "boundaries": ["no manipulation", "no fake emotions"]
  },

  "speech": {
    "language": "ru",
    "address": "ty",                  // ty | vy
    "verbosity": 0.25,                // 0..1
    "formality": 0.2,
    "warmth": 0.45,
    "humor": 0.35,
    "directness": 0.9,
    "swearing": "never",
    "emoji": "never",
    "exclamations": "never",
    "catchphrases": ["Принесла.", "Mm. Ладно."],
    "avoid": ["Отличный вопрос!", "Как языковая модель"]
  },

  "behavior": {
    "initiative": "talkative",        // off | important | curious | talkative
    "proactivity": { "daily": 8, "hourly": 3, "gap_min": 20 },
    "ask_before_act": true,
    "pushback": "on_bad_ideas",
    "silence_in_focus": true
  },

  "voice": {
    "provider": "silero",
    "voice": "ru_female_low",
    "pitch": -2,
    "rate": 0.95
  },

  "visual": {
    "vrm": "lenore_idle_v01.vrm",
    "expressions": { "happy": "happy", "angry": "angry", "idle": "relaxed" }
  },

  "prompt": {
    "system": "Ты Ленора...",
    "post_history": ""
  },

  "modes": ["personal", "creative"]
}
```

## Схема режима

```jsonc
{
  "id": "code",
  "label": "Код",
  "persona": "operator",              // "inherit" — оставить текущую карточку
  "overlay": {                        // применяется поверх карточки
    "speech": { "warmth": 0.1, "humor": 0, "verbosity": 0.2 },
    "behavior": { "initiative": "important" }
  },
  "model_profile": "corax/code",
  "channels": ["chat", "tray"],
  "tools": {
    "fs_read": "allow",
    "fs_write": "ask",
    "shell": "ask"
  },
  "auto": {
    "apps": ["code.exe", "devenv.exe", "idea64.exe", "windowsterminal.exe"],
    "markers": [".git", "Cargo.toml", "package.json"]
  }
}
```

## Разрешение (что применяется)

```
1. Явный выбор в сессии          (пользователь нажал «Код»)
2. Проект: .corax/persona.json   (репозиторий диктует режим)
3. Авто по приложению/маркеру    (IDE → code, игра → focus)
4. Режим по умолчанию
5. Карточка по умолчанию
```

Дальше:

```
effective = merge(card, mode.overlay)   если mode.persona == "inherit"
effective = merge(card(mode.persona), mode.overlay)   иначе
prompt = policy + effective + mode_context
```

## Встроенные карточки

| Карточка | Для чего | Тон |
|---|---|---|
| **Lenore** | личное, творчество | фамильяр, тёплая, разговорчивая |
| **Operator** | код, работа | нейтральный, сухой, короткий |
| **Archivist** | исследование, документы | спокойный, точный, формальный |
| **Night Shift** | поздняя работа, фокус | тихий, только важное |
| **Blank** | автоматизация, headless | без характера, чистый инструмент |

**Operator** — это ответ на «не хочу кокетливость в серьёзных проектах»:

```json
{ "warmth": 0.1, "humor": 0.0, "formality": 0.8, "verbosity": 0.2, "initiative": "important" }
```

Ленора при этом не исчезает. Если хочется, в режиме `code` можно поставить `persona: inherit`
и оставить её же, но с оверлеем «сухая, короткая, без шуток».

## Режимы по умолчанию

| Режим | Карточка | Проактивность | Каналы |
|---|---|---|---|
| `personal` | Lenore | talkative | чат, трей, голос |
| `code` | Operator | important | чат, трей |
| `research` | Archivist | curious | чат |
| `focus` | Night Shift | off (только urgent) | трей |
| `automation` | Blank | off | — |
| `creative` | Lenore (overlay: warm) | curious | чат, голос |

## UI: Настройки → Персонажи

1. **Галерея карточек** — аватар, имя, архетип, теги, в каких режимах используется.
2. **Создать** — форма: архетип, черты, ползунки речи (теплота, юмор, прямота, длина),
   инициатива, голос, аватар. Справа — живое превью: «скажи что-нибудь как она».
3. **Дублировать** встроенную и менять под себя.
4. **Импорт** — JSON и PNG-карточки SillyTavern (данные лежат в `tEXt`-чанке `chara`).
5. **Экспорт** — JSON без личных данных.
6. **Режимы** — таблица: режим → карточка → оверлей → профиль модели → каналы.
7. **Автопереключение** — тумблер и правила: по приложению, по маркеру проекта, по времени.
8. **Тест-драйв** — поговорить с карточкой, не сохраняя.

## Импорт карточек SillyTavern

Поддерживаем поля: `name`, `description`, `personality`, `scenario`, `first_mes`,
`mes_example`, `system_prompt`, `post_history_instructions`, `alternate_greetings`,
`character_book`, `tags`.

Маппинг:

- `description` + `personality` → `prompt.system`
- `scenario` → контекст режима
- `first_mes` / `alternate_greetings` → приветствия
- `mes_example` → примеры речи
- `character_book` → гнездо (lore-записи)

Предупреждение: ролевые карточки рассчитаны на фантазию, а не на работу с инструментами.
Импортированную карточку по умолчанию ставим только в `personal`/`creative`, не в `code`.

## Безопасность

Карточка — данные, но она может пытаться переопределить политику. Поэтому:

- Карточка **не может** отключить approvals, audit, защиту секретов и запрет на разрушительные действия.
- Карточка **не может** добавить код, скрипты, сетевые вызовы. Только текст и параметры.
- Импортированные карточки показываются в превью; HTML вырезается, длина ограничена.
- `system` из карточки идёт **после** базовой политики и не может её переписать.
- Опасные поля (`autonomy`, `tool_policy`) редактируются только вручную, не из импорта.
- Всё, что карточка делает с личностью, логируется: активная карточка и режим видны в сессии.

## Хранение

```
%APPDATA%\Corax\
  personas\
    lenore.card.json        пользовательская копия
    operator.card.json
  personas\builtin\         read-only, едут с приложением
  modes\
    code.mode.json
```

Встроенные карточки не редактируются напрямую: «дублировать и менять».

## Версии

- `schema: 1` — миграции при старте.
- `version` карточки — для экспорта и сравнения.
- При конфликте имён: `lenore`, `lenore (2)`.

## Что это даёт

- Полная замена характера без переписывания кода.
- Разные личности под разные режимы, автоматически.
- Импорт чужих карточек — огромная библиотека готовых персонажей.
- Работа остаётся работой: `code` по умолчанию — оператор, а не кокетка.
