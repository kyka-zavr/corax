import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { PersonaCard, Profile, SettingsExtras } from './api';
import { Dropdown } from './Dropdown';
import { modelLabel } from './labels';
import {
  ACCENTS,
  applyAccent,
  applyDensity,
  applyMotion,
  saveAccent,
  saveDensity,
  saveMotion,
  savedAccent,
  savedDensity,
  savedMotion,
  type Density,
} from './theme';

type AccessMode = 'ask' | 'auto' | 'full';

type Props = {
  cwd: string;
  setCwd: (value: string) => void;
  accessMode: AccessMode;
  setAccessMode: (value: AccessMode) => void;
  maxSteps: number;
  setMaxSteps: (value: number) => void;
  profile: string;
  setProfile: (value: string) => void;
  profiles: Profile[];
  personas: PersonaCard[];
  sessions: number;
  online: boolean;
  localBase?: string;
  deepseekReady: boolean;
  version?: string;
  extras: SettingsExtras;
  onExtrasChange: (updater: (current: SettingsExtras) => SettingsExtras) => void;
  onClose: () => void;
  onSave: () => Promise<void> | void;
};

const SECTIONS = [
  { id: 'general', label: 'Общие' },
  { id: 'providers', label: 'Провайдеры' },
  { id: 'models', label: 'Модели' },
  { id: 'local', label: 'Локальные модели' },
  { id: 'persona', label: 'Персона' },
  { id: 'voice', label: 'Голос' },
  { id: 'avatar', label: 'Аватар' },
  { id: 'proactivity', label: 'Проактивность' },
  { id: 'extensions', label: 'Расширения' },
  { id: 'memory', label: 'Память' },
  { id: 'appearance', label: 'Внешний вид' },
  { id: 'data', label: 'Данные' },
  { id: 'keys', label: 'Горячие клавиши' },
  { id: 'updates', label: 'Обновления' },
  { id: 'about', label: 'О программе' },
] as const;

type SectionId = (typeof SECTIONS)[number]['id'];

const ACCESS_OPTIONS = [
  { value: 'ask', label: 'Спрашивать', note: 'подтверждение' },
  { value: 'auto', label: 'Подтверждать за меня', note: 'кроме shell' },
  { value: 'full', label: 'Полный доступ', note: 'без вопросов' },
];

const TTS_OPTIONS = [
  { value: 'silero', label: 'Silero', note: 'русский, локально' },
  { value: 'piper', label: 'Piper', note: 'локально' },
  { value: 'edge', label: 'Edge-TTS', note: 'облако, бесплатно' },
  { value: 'elevenlabs', label: 'ElevenLabs', note: 'ключ' },
  { value: 'xtts', label: 'XTTS', note: 'клонирование' },
];

const STT_OPTIONS = [
  { value: 'whisper-small', label: 'Whisper small', note: 'быстро' },
  { value: 'whisper-medium', label: 'Whisper medium', note: 'точнее' },
  { value: 'gigaam', label: 'GigaAM', note: 'русский' },
];

const VOICE_OPTIONS = [
  { value: 'lenore', label: 'Lenore' },
  { value: 'lenore-soft', label: 'Lenore · мягко' },
  { value: 'operator', label: 'Operator' },
];

const CHANNEL_OPTIONS = [
  { value: 'stable', label: 'Стабильный', note: 'релизы' },
  { value: 'beta', label: 'Бета', note: 'раньше, рискованнее' },
];

const AVATAR_MODES = [
  { value: 'live2d', label: 'Live2D · 2D' },
  { value: 'vrm', label: 'VRM · 3D' },
  { value: 'off', label: 'Выключен' },
];

const INITIATIVE_OPTIONS = [
  { value: 'off', label: 'Молчать', note: 'только urgent' },
  { value: 'important', label: 'Важное', note: 'редко' },
  { value: 'curious', label: 'Любопытное', note: 'по теме' },
  { value: 'talkative', label: 'Разговорчивая', note: 'по умолчанию' },
];

const MODES = [
  ['personal', 'Lenore', 'talkative', 'чат · трей · голос'],
  ['code', 'Operator', 'important', 'чат · трей'],
  ['research', 'Archivist', 'curious', 'чат'],
  ['focus', 'Night Shift', 'off', 'трей'],
  ['automation', 'Blank', 'off', '—'],
  ['creative', 'Lenore · warm', 'curious', 'чат · голос'],
];

function Section({
  title,
  desc,
  badge,
  children,
}: {
  title: string;
  desc?: string;
  badge?: string;
  children: ReactNode;
}) {
  return (
    <section className="settings-section">
      <header className="settings-section-head">
        <div className="settings-section-title">
          <h3>{title}</h3>
          {badge && <span className="soon">{badge}</span>}
        </div>
        {desc && <p>{desc}</p>}
      </header>
      <div className="settings-section-body">{children}</div>
    </section>
  );
}

function Toggle({
  label,
  note,
  checked,
  onChange,
}: {
  label: string;
  note?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`toggle-row ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle-copy">
        <span className="toggle-label">{label}</span>
        {note && <span className="toggle-note">{note}</span>}
      </span>
      <span className="toggle-track">
        <span className="toggle-thumb" />
      </span>
    </button>
  );
}

function ProviderCard({
  name,
  ready,
  readyLabel,
  base,
  detail,
}: {
  name: string;
  ready: boolean;
  readyLabel: string;
  base: string;
  detail: string;
}) {
  return (
    <div className="provider-card">
      <div className="provider-head">
        <span className={`dot ${ready ? 'on' : 'off'}`} />
        <span className="provider-name">{name}</span>
        <span className={`tag ${ready ? 'on' : ''}`}>{readyLabel}</span>
      </div>
      <div className="provider-meta">
        <span className="mono">{base}</span>
        <span>{detail}</span>
      </div>
    </div>
  );
}

export function SettingsDialog({
  cwd,
  setCwd,
  accessMode,
  setAccessMode,
  maxSteps,
  setMaxSteps,
  profile,
  setProfile,
  profiles,
  personas,
  sessions,
  online,
  localBase,
  deepseekReady,
  version,
  extras,
  onExtrasChange,
  onClose,
  onSave,
}: Props) {
  const [section, setSection] = useState<SectionId>('general');
  const [accent, setAccent] = useState(() => savedAccent() ?? ACCENTS[0].value);
  const [motion, setMotion] = useState(() => savedMotion());
  const [density, setDensity] = useState<Density>(() => savedDensity());
  const [saving, setSaving] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // A portaled dropdown closes first; keep the dialog open.
      if (document.querySelector('.dropdown-menu')) return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [section]);

  const localProfiles = profiles.filter((item) => item.provider === 'local');
  const modelOptions = profiles.map((item) => ({
    value: item.id,
    label: modelLabel(item.id),
  }));

  function pickAccent(value: string) {
    setAccent(value);
    applyAccent(value);
    saveAccent(value);
  }

  function pickMotion(value: boolean) {
    setMotion(value);
    applyMotion(value);
    saveMotion(value);
  }

  function pickDensity(value: Density) {
    setDensity(value);
    applyDensity(value);
    saveDensity(value);
  }

  function updateGroup<K extends keyof SettingsExtras>(
    key: K,
    patch: Partial<SettingsExtras[K]>,
  ) {
    onExtrasChange(
      (current) =>
        ({
          ...current,
          [key]: { ...current[key], ...patch },
        }) as SettingsExtras,
    );
  }

  async function handleSave() {
    setSaving(true);
    await onSave();
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal settings-modal"
        role="dialog"
        aria-label="Настройки"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <div className="modal-title">Настройки</div>
            <div className="modal-kicker">CORAX · LENORE</div>
          </div>
          <button className="close-btn" onClick={onClose} title="Закрыть">
            ×
          </button>
        </div>

        <div className="settings-body">
          <nav className="settings-nav">
            {SECTIONS.map((item, index) => (
              <button
                key={item.id}
                className={`settings-tab ${section === item.id ? 'on' : ''}`}
                onClick={() => setSection(item.id)}
              >
                <span className="settings-tab-index">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span className="settings-tab-label">{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="settings-content" ref={contentRef}>
            {section === 'general' && (
              <Section title="Общие" desc="Как агент работает на этой машине.">
                <label className="field">
                  <span className="field-label">Рабочая папка</span>
                  <input
                    className="field-input mono"
                    value={cwd}
                    onChange={(event) => setCwd(event.target.value)}
                    spellCheck={false}
                  />
                </label>

                <div className="field">
                  <span className="field-label">Доступ агента</span>
                  <Dropdown
                    className="settings-dropdown"
                    value={accessMode}
                    onChange={(value) => setAccessMode(value as AccessMode)}
                    options={ACCESS_OPTIONS}
                  />
                </div>

                <div className="field-grid">
                  <label className="field">
                    <span className="field-label">Лимит шагов</span>
                    <input
                      className="field-input mono"
                      type="number"
                      min={1}
                      max={40}
                      value={maxSteps}
                      onChange={(event) =>
                        setMaxSteps(Number(event.target.value) || 12)
                      }
                    />
                  </label>

                  <div className="field">
                    <span className="field-label">Профиль по умолчанию</span>
                    <Dropdown
                      className="settings-dropdown"
                      value={profile}
                      onChange={setProfile}
                      options={modelOptions}
                    />
                  </div>
                </div>

                <p className="section-note">
                  «Полный доступ» отключает approval-карточки: агент пишет и
                  запускает команды без вопросов. Включай осознанно.
                </p>

                <div className="section-subhead">Окно и запуск</div>

                <Toggle
                  label="Запускать вместе с Windows"
                  note="автозапуск при входе"
                  checked={extras.desktop.autostart}
                  onChange={(value) =>
                    updateGroup('desktop', { autostart: value })
                  }
                />
                <Toggle
                  label="Иконка в трее"
                  note="свёрнутое окно остаётся доступным"
                  checked={extras.desktop.tray}
                  onChange={(value) => updateGroup('desktop', { tray: value })}
                />
                <Toggle
                  label="Закрывать в трей"
                  note="крестик прячет окно, а не выходит"
                  checked={extras.desktop.close_to_tray}
                  onChange={(value) =>
                    updateGroup('desktop', { close_to_tray: value })
                  }
                />

                <div className="field-grid">
                  <label className="field">
                    <span className="field-label">Хоткей окна</span>
                    <input
                      className="field-input mono"
                      value={extras.desktop.hotkey}
                      onChange={(event) =>
                        updateGroup('desktop', { hotkey: event.target.value })
                      }
                      spellCheck={false}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Аварийный стоп</span>
                    <input
                      className="field-input mono"
                      value={extras.desktop.stop_hotkey}
                      onChange={(event) =>
                        updateGroup('desktop', {
                          stop_hotkey: event.target.value,
                        })
                      }
                      spellCheck={false}
                    />
                  </label>
                </div>

                <p className="section-note">
                  Трей, глобальные хоткеи и автозапуск подключим на этапе
                  «лицо и ежедневное использование». Значения уже сохраняются.
                </p>
              </Section>
            )}

            {section === 'providers' && (
              <Section
                title="Провайдеры"
                desc="Куда уходят запросы и чем проверяется доступ."
              >
                <div className="provider-list">
                  <ProviderCard
                    name="DeepSeek"
                    ready={deepseekReady}
                    readyLabel={deepseekReady ? 'ключ найден' : 'нет ключа'}
                    base="https://api.deepseek.com"
                    detail="deepseek-flash · deepseek-v4-pro"
                  />
                  <ProviderCard
                    name="Локальный стек"
                    ready={Boolean(online)}
                    readyLabel={online ? 'доступен' : 'недоступен'}
                    base={localBase ?? 'http://127.0.0.1:5800/v1'}
                    detail="llama-swap · general-8b-abl"
                  />
                </div>

                <div className="section-subhead">Добавить провайдера</div>
                <div className="preset-row">
                  {[
                    'OpenAI',
                    'Anthropic',
                    'OpenRouter',
                    'Ollama',
                    'LM Studio',
                    'vLLM',
                    'свой OpenAI-совместимый',
                  ].map((name) => (
                    <span key={name} className="tag">
                      {name}
                    </span>
                  ))}
                </div>
                <div className="action-row">
                  <button className="btn" disabled>
                    Добавить провайдера
                  </button>
                  <span className="soon">следующий этап</span>
                </div>
                <p className="section-note">
                  Ключи будут храниться через DPAPI, в settings.json попадёт
                  только ссылка. Проверка провайдера: пинг, tool-calling, JSON.
                </p>
              </Section>
            )}

            {section === 'models' && (
              <Section
                title="Модели"
                desc="Профили, которые видит интерфейс, и куда каждый уходит."
              >
                <div className="model-list">
                  {profiles.map((item) => {
                    const active = item.id === profile;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`model-row ${active ? 'on' : ''}`}
                        onClick={() => setProfile(item.id)}
                      >
                        <span className="model-row-main">
                          <span className="model-row-name">
                            {modelLabel(item.id)}
                          </span>
                          <span className="model-row-id">{item.id}</span>
                        </span>
                        <span className="model-row-meta">
                          <span
                            className={`tag ${
                              item.provider === 'local' ? 'local' : 'cloud'
                            }`}
                          >
                            {item.provider === 'local' ? 'локально' : 'облако'}
                          </span>
                          {item.upstream && (
                            <span className="tag">{item.upstream}</span>
                          )}
                          {typeof item.context_length === 'number' && (
                            <span className="tag">
                              {Math.round(item.context_length / 1000)}k
                            </span>
                          )}
                          {active && <span className="tag on">выбрана</span>}
                        </span>
                      </button>
                    );
                  })}
                  {!profiles.length && (
                    <div className="empty-line">шлюз не отдал профили</div>
                  )}
                </div>
                <p className="section-note">
                  Нажми на профиль, чтобы выбрать его по умолчанию. Провайдер и
                  upstream показаны из маршрутизации шлюза. Цепочки фолбэков и
                  температура — на этапе менеджера профилей.
                </p>
              </Section>
            )}

            {section === 'local' && (
              <Section
                title="Локальные модели"
                desc="llama.cpp и llama-swap на этой машине."
              >
                <div className="status-line">
                  <span className={`dot ${online ? 'on' : 'off'}`} />
                  <span>{online ? 'шлюз работает' : 'шлюз недоступен'}</span>
                  <span className="sep">/</span>
                  <span className="mono muted">
                    {localBase ?? 'http://127.0.0.1:5800/v1'}
                  </span>
                </div>

                <div className="local-block">
                  <div className="field-label">Локальные профили</div>
                  <div className="local-list">
                    {localProfiles.map((item) => (
                      <div key={item.id} className="local-row">
                        <span>{modelLabel(item.id)}</span>
                        <span className="tag">{item.upstream}</span>
                      </div>
                    ))}
                    {!localProfiles.length && (
                      <div className="empty-line">
                        локальных профилей пока нет
                      </div>
                    )}
                  </div>
                </div>

                <div className="local-block">
                  <div className="field-label">Запуск</div>
                  <code className="code-line">.\scripts\start-models.ps1</code>
                  <p className="section-note">
                    Скрипт поднимает llama-swap и модели из папки{' '}
                    <code>models\</code>. При первом запросе к локальному
                    профилю приложение запускает стек само и ждёт готовности.
                  </p>
                </div>

                <div className="local-block">
                  <div className="field-label">Автообнаружение</div>
                  <div className="local-list">
                    {[
                      ['Ollama', '127.0.0.1:11434'],
                      ['LM Studio', '127.0.0.1:1234'],
                      ['vLLM', '127.0.0.1:8080'],
                    ].map(([name, address]) => (
                      <div key={name} className="local-row">
                        <span>{name}</span>
                        <span className="mono muted">{address}</span>
                        <span className="tag">не проверено</span>
                      </div>
                    ))}
                  </div>
                  <p className="section-note">
                    Поиск локальных серверов, скачивание GGUF и загрузка/выгрузка
                    появятся вместе с менеджером провайдеров.
                  </p>
                </div>
              </Section>
            )}

            {section === 'persona' && (
              <Section title="Персона" desc="Кто говорит с тобой в чате.">
                <div className="persona-list">
                  {personas.map((item) => (
                    <div key={item.id} className="persona-card">
                      <div className="persona-head">
                        <span className="persona-name">{item.name}</span>
                        {item.tags?.length ? (
                          <span className="tag-row">
                            {item.tags.map((tag) => (
                              <span key={tag} className="tag">
                                {tag}
                              </span>
                            ))}
                          </span>
                        ) : null}
                      </div>
                      {item.description && (
                        <p className="persona-desc">{item.description}</p>
                      )}
                    </div>
                  ))}
                  {!personas.length && (
                    <div className="empty-line">реестр персон пуст</div>
                  )}
                </div>

                <div className="section-subhead">Режимы</div>
                <div className="mode-table">
                  {MODES.map(([mode, card, initiative, channels]) => (
                    <div key={mode} className="mode-row">
                      <span className="mode-name">{mode}</span>
                      <span>{card}</span>
                      <span className="tag">{initiative}</span>
                      <span className="mono muted">{channels}</span>
                    </div>
                  ))}
                </div>
                <p className="section-note">
                  Целевые режимы из docs/15. Реестр сейчас содержит Lenore и
                  Operator; создание, дублирование, импорт SillyTavern и
                  тест-драйв — на этапе персон.
                </p>
              </Section>
            )}

            {section === 'voice' && (
              <Section
                title="Голос"
                desc="Озвучка ответов и ввод голосом."
                badge="не подключено"
              >
                <Toggle
                  label="Озвучивать ответы"
                  note="TTS отвечает голосом Леноры"
                  checked={extras.voice.enabled}
                  onChange={(value) => updateGroup('voice', { enabled: value })}
                />

                <div className="field-grid wide">
                  <div className="field">
                    <span className="field-label">Синтез речи</span>
                    <Dropdown
                      className="settings-dropdown"
                      value={extras.voice.tts}
                      onChange={(value) => updateGroup('voice', { tts: value })}
                      options={TTS_OPTIONS}
                    />
                  </div>
                  <div className="field">
                    <span className="field-label">Распознавание</span>
                    <Dropdown
                      className="settings-dropdown"
                      value={extras.voice.stt}
                      onChange={(value) => updateGroup('voice', { stt: value })}
                      options={STT_OPTIONS}
                    />
                  </div>
                </div>

                <div className="field-grid wide">
                  <div className="field">
                    <span className="field-label">Голос</span>
                    <Dropdown
                      className="settings-dropdown"
                      value={extras.voice.voice}
                      onChange={(value) =>
                        updateGroup('voice', { voice: value })
                      }
                      options={VOICE_OPTIONS}
                    />
                  </div>
                  <div className="field">
                    <span className="field-label">Скорость речи</span>
                    <div className="range-row">
                      <input
                        type="range"
                        min={0.7}
                        max={1.3}
                        step={0.05}
                        value={extras.voice.rate}
                        onChange={(event) =>
                          updateGroup('voice', {
                            rate: Number(event.target.value),
                          })
                        }
                      />
                      <span className="range-value mono">
                        {extras.voice.rate.toFixed(2)}×
                      </span>
                    </div>
                  </div>
                </div>

                <Toggle
                  label="Push-to-talk"
                  note="микрофон только пока держишь клавишу"
                  checked={extras.voice.push_to_talk}
                  onChange={(value) =>
                    updateGroup('voice', { push_to_talk: value })
                  }
                />
                <Toggle
                  label="Barge-in"
                  note="перебить озвучку голосом"
                  checked={extras.voice.barge_in}
                  onChange={(value) =>
                    updateGroup('voice', { barge_in: value })
                  }
                />

                <div className="field-grid wide">
                  <label className="field">
                    <span className="field-label">Микрофон</span>
                    <input
                      className="field-input mono"
                      value={extras.voice.input_device}
                      placeholder="системный по умолчанию"
                      onChange={(event) =>
                        updateGroup('voice', {
                          input_device: event.target.value,
                        })
                      }
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Вывод</span>
                    <input
                      className="field-input mono"
                      value={extras.voice.output_device}
                      placeholder="системный по умолчанию"
                      onChange={(event) =>
                        updateGroup('voice', {
                          output_device: event.target.value,
                        })
                      }
                    />
                  </label>
                </div>

                <p className="section-note">
                  Движки: Silero, Piper, Edge-TTS, ElevenLabs, XTTS; STT —
                  whisper.cpp и GigaAM. Настройки сохраняются, сам конвейер
                  подключим на этапе «голос».
                </p>
              </Section>
            )}

            {section === 'avatar' && (
              <Section
                title="Аватар"
                desc="Тело Леноры: 2D Live2D, VRM или выключено."
                badge="не подключено"
              >
                <div className="field-grid wide">
                  <div className="field">
                    <span className="field-label">Режим</span>
                    <Dropdown
                      className="settings-dropdown"
                      value={extras.avatar.mode}
                      onChange={(value) =>
                        updateGroup('avatar', { mode: value })
                      }
                      options={AVATAR_MODES}
                    />
                  </div>
                  <label className="field">
                    <span className="field-label">Модель</span>
                    <input
                      className="field-input mono"
                      value={extras.avatar.model}
                      placeholder="lenore.model3.json"
                      onChange={(event) =>
                        updateGroup('avatar', { model: event.target.value })
                      }
                    />
                  </label>
                </div>

                <label className="field">
                  <span className="field-label">VTube Studio</span>
                  <input
                    className="field-input mono"
                    value={extras.avatar.vts_url}
                    onChange={(event) =>
                      updateGroup('avatar', { vts_url: event.target.value })
                    }
                    spellCheck={false}
                  />
                </label>

                <Toggle
                  label="Всегда сверху"
                  note="отдельное окно аватара поверх остальных"
                  checked={extras.avatar.always_on_top}
                  onChange={(value) =>
                    updateGroup('avatar', { always_on_top: value })
                  }
                />

                <div className="field-grid wide">
                  <div className="field">
                    <span className="field-label">Масштаб</span>
                    <div className="range-row">
                      <input
                        type="range"
                        min={0.5}
                        max={2}
                        step={0.05}
                        value={extras.avatar.scale}
                        onChange={(event) =>
                          updateGroup('avatar', {
                            scale: Number(event.target.value),
                          })
                        }
                      />
                      <span className="range-value mono">
                        {extras.avatar.scale.toFixed(2)}×
                      </span>
                    </div>
                  </div>
                  <div className="field">
                    <span className="field-label">Прозрачность</span>
                    <div className="range-row">
                      <input
                        type="range"
                        min={0.3}
                        max={1}
                        step={0.05}
                        value={extras.avatar.opacity}
                        onChange={(event) =>
                          updateGroup('avatar', {
                            opacity: Number(event.target.value),
                          })
                        }
                      />
                      <span className="range-value mono">
                        {Math.round(extras.avatar.opacity * 100)}%
                      </span>
                    </div>
                  </div>
                </div>

                <p className="section-note">
                  Арт и риг остаются твоими: Cubism для Live2D, VRM для 3D.
                  Окно аватара подключим на этапе «лицо».
                </p>
              </Section>
            )}

            {section === 'proactivity' && (
              <Section
                title="Проактивность"
                desc="Когда Ленора пишет первой и по каким каналам."
                badge="не подключено"
              >
                <div className="field">
                  <span className="field-label">Уровень инициативы</span>
                  <Dropdown
                    className="settings-dropdown"
                    value={extras.proactivity.level}
                    onChange={(value) =>
                      updateGroup('proactivity', { level: value })
                    }
                    options={INITIATIVE_OPTIONS}
                  />
                </div>

                <div className="field-grid wide">
                  <label className="field">
                    <span className="field-label">Тихие часы с</span>
                    <input
                      className="field-input mono"
                      type="time"
                      value={extras.proactivity.quiet_from}
                      onChange={(event) =>
                        updateGroup('proactivity', {
                          quiet_from: event.target.value,
                        })
                      }
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">до</span>
                    <input
                      className="field-input mono"
                      type="time"
                      value={extras.proactivity.quiet_to}
                      onChange={(event) =>
                        updateGroup('proactivity', {
                          quiet_to: event.target.value,
                        })
                      }
                    />
                  </label>
                </div>

                <div className="section-subhead">Каналы</div>
                <Toggle
                  label="Чат"
                  checked={extras.proactivity.channel_chat}
                  onChange={(value) =>
                    updateGroup('proactivity', { channel_chat: value })
                  }
                />
                <Toggle
                  label="Трей"
                  checked={extras.proactivity.channel_tray}
                  onChange={(value) =>
                    updateGroup('proactivity', { channel_tray: value })
                  }
                />
                <Toggle
                  label="Пет"
                  checked={extras.proactivity.channel_pet}
                  onChange={(value) =>
                    updateGroup('proactivity', { channel_pet: value })
                  }
                />
                <Toggle
                  label="Голос"
                  checked={extras.proactivity.channel_voice}
                  onChange={(value) =>
                    updateGroup('proactivity', { channel_voice: value })
                  }
                />

                <label className="field">
                  <span className="field-label">Не приносить темы</span>
                  <input
                    className="field-input"
                    value={extras.proactivity.topics_deny}
                    placeholder="сборки, перерывы, вода"
                    onChange={(event) =>
                      updateGroup('proactivity', {
                        topics_deny: event.target.value,
                      })
                    }
                  />
                </label>

                <p className="section-note">
                  Presence, scheduler и decision-prompt появятся на этапе
                  памяти. Сейчас фиксируются только твои предпочтения.
                </p>
              </Section>
            )}

            {section === 'extensions' && (
              <Section
                title="Расширения"
                desc="Скиллы, MCP и плагины."
                badge="не подключено"
              >
                <div className="preset-row">
                  <span className="tag on">Скиллы</span>
                  <span className="tag">MCP</span>
                  <span className="tag">Плагины</span>
                </div>

                <Toggle
                  label="MCP-клиент"
                  note="подключать внешние серверы инструментов"
                  checked={extras.extensions.mcp_enabled}
                  onChange={(value) =>
                    updateGroup('extensions', { mcp_enabled: value })
                  }
                />
                <Toggle
                  label="Разрешить скрипты скиллов"
                  note="по умолчанию выключено"
                  checked={extras.extensions.allow_scripts}
                  onChange={(value) =>
                    updateGroup('extensions', { allow_scripts: value })
                  }
                />
                <Toggle
                  label="Песочница"
                  note="Job Object, restricted token, без сети"
                  checked={extras.extensions.sandbox}
                  onChange={(value) =>
                    updateGroup('extensions', { sandbox: value })
                  }
                />
                <Toggle
                  label="Проверять обновления"
                  note="показывать diff перед установкой"
                  checked={extras.extensions.auto_update}
                  onChange={(value) =>
                    updateGroup('extensions', { auto_update: value })
                  }
                />

                <div className="local-block">
                  <div className="field-label">Уровни доверия</div>
                  <div className="local-list">
                    {[
                      ['official', 'подписано нами'],
                      ['verified', 'известный автор, скан чист'],
                      ['community', 'скан + песочница'],
                    ].map(([level, note]) => (
                      <div key={level} className="local-row">
                        <span className="mono">{level}</span>
                        <span className="muted">{note}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <p className="section-note">
                  Реестр скиллов, поиск, установка и MCP-клиент — этап 6. Никакой
                  телеметрии: список установленного никуда не уходит.
                </p>
              </Section>
            )}

            {section === 'memory' && (
              <Section
                title="Память"
                desc="История, факты и гнездо."
                badge="не подключено"
              >
                <div className="field-grid wide">
                  <label className="field">
                    <span className="field-label">Хранить историю, дней</span>
                    <input
                      className="field-input mono"
                      type="number"
                      min={7}
                      max={3650}
                      value={extras.memory.retention_days}
                      onChange={(event) =>
                        updateGroup('memory', {
                          retention_days: Number(event.target.value) || 90,
                        })
                      }
                    />
                  </label>
                </div>

                <Toggle
                  label="Запоминать факты"
                  note="автоизвлечение в конце сессии"
                  checked={extras.memory.autosave_facts}
                  onChange={(value) =>
                    updateGroup('memory', { autosave_facts: value })
                  }
                />
                <Toggle
                  label="Приватный режим"
                  note="не сохранять новые сообщения"
                  checked={extras.memory.private_mode}
                  onChange={(value) =>
                    updateGroup('memory', { private_mode: value })
                  }
                />
                <Toggle
                  label="Гнездо"
                  note="личные заметки и тайники Леноры"
                  checked={extras.memory.nest_enabled}
                  onChange={(value) =>
                    updateGroup('memory', { nest_enabled: value })
                  }
                />

                <div className="data-grid">
                  <div className="data-row">
                    <span>Поиск</span>
                    <code>FTS5 · v1</code>
                  </div>
                  <div className="data-row">
                    <span>Эмбеддинги</span>
                    <code>bge-m3 · v2</code>
                  </div>
                  <div className="data-row">
                    <span>Архив</span>
                    <code>90 дней</code>
                  </div>
                </div>

                <p className="section-note">
                  FTS5-память, автоизвлечение фактов, гнездо и архив — этап 6.
                  Память локальная и не уезжает в облако.
                </p>
              </Section>
            )}

            {section === 'appearance' && (
              <Section
                title="Внешний вид"
                desc="Акцент интерфейса — всё остальное остаётся тёмным."
              >
                <div className="field-label">Акцент</div>
                <div className="accent-grid">
                  {ACCENTS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`accent-swatch ${
                        accent === item.value ? 'on' : ''
                      }`}
                      style={{ '--swatch': item.value } as CSSProperties}
                      onClick={() => pickAccent(item.value)}
                    >
                      <span className="accent-dot" />
                      <span className="accent-name">{item.label}</span>
                    </button>
                  ))}
                </div>
                <div className="section-subhead">Движение и плотность</div>

                <Toggle
                  label="Плавные анимации"
                  note="выключить, если нужна мгновенная реакция"
                  checked={motion}
                  onChange={pickMotion}
                />

                <div className="field">
                  <span className="field-label">Плотность</span>
                  <Dropdown
                    className="settings-dropdown"
                    value={density}
                    onChange={(value) => pickDensity(value as Density)}
                    options={[
                      { value: 'normal', label: 'Обычная', note: 'как сейчас' },
                      {
                        value: 'compact',
                        label: 'Компактная',
                        note: 'меньше отступов',
                      },
                    ]}
                  />
                </div>

                <p className="section-note">
                  Внешний вид хранится локально и применяется сразу. Тема —
                  только тёмная.
                </p>
              </Section>
            )}

            {section === 'data' && (
              <Section title="Данные" desc="История и локальное состояние.">
                <div className="data-grid">
                  <div className="data-row">
                    <span>База истории</span>
                    <code>%APPDATA%\Corax\corax.db</code>
                  </div>
                  <div className="data-row">
                    <span>Разговоров</span>
                    <code>{sessions}</code>
                  </div>
                  <div className="data-row">
                    <span>Профилей</span>
                    <code>{profiles.length}</code>
                  </div>
                  <div className="data-row">
                    <span>Персон</span>
                    <code>{personas.length}</code>
                  </div>
                  <div className="data-row">
                    <span>Шлюз</span>
                    <code>127.0.0.1:8787</code>
                  </div>
                </div>

                <div className="action-row">
                  <button className="btn" disabled>
                    Экспорт
                  </button>
                  <button className="btn" disabled>
                    Очистить историю
                  </button>
                  <span className="soon">скоро</span>
                </div>

                <p className="section-note">
                  Экспорт, импорт, резервная копия и полное удаление появятся
                  вместе с памятью. Секреты и приватные записи в экспорт не
                  попадают.
                </p>
              </Section>
            )}

            {section === 'keys' && (
              <Section title="Горячие клавиши" desc="Основные сочетания.">
                <div className="keys-list">
                  {[
                    ['Enter', 'отправить сообщение'],
                    ['Shift + Enter', 'перенос строки'],
                    ['Esc', 'закрыть настройки или меню'],
                    [extras.desktop.hotkey, 'показать или скрыть окно'],
                    [extras.desktop.stop_hotkey, 'аварийный стоп агента'],
                    ['Ctrl + R', 'перезагрузить интерфейс'],
                  ].map(([keys, action]) => (
                    <div key={keys} className="key-row">
                      <kbd>{keys}</kbd>
                      <span>{action}</span>
                    </div>
                  ))}
                </div>
                <p className="section-note">
                  Глобальные хоткеи начнут работать вместе с треем и mini-окном;
                  сейчас они сохраняются в настройках.
                </p>
              </Section>
            )}

            {section === 'updates' && (
              <Section
                title="Обновления"
                desc="Канал и поведение обновлений."
                badge="не подключено"
              >
                <div className="field">
                  <span className="field-label">Канал</span>
                  <Dropdown
                    className="settings-dropdown"
                    value={extras.updates.channel}
                    onChange={(value) =>
                      updateGroup('updates', { channel: value })
                    }
                    options={CHANNEL_OPTIONS}
                  />
                </div>

                <Toggle
                  label="Проверять при запуске"
                  note="тихая проверка без установки"
                  checked={extras.updates.check_on_start}
                  onChange={(value) =>
                    updateGroup('updates', { check_on_start: value })
                  }
                />
                <Toggle
                  label="Устанавливать автоматически"
                  note="не рекомендуется: без подтверждения"
                  checked={extras.updates.auto_install}
                  onChange={(value) =>
                    updateGroup('updates', { auto_install: value })
                  }
                />

                <div className="status-line">
                  <span className={`dot ${online ? 'on' : 'off'}`} />
                  <span>текущая версия {version ?? '0.1.0'}</span>
                  <span className="sep">/</span>
                  <span className="mono muted">github releases</span>
                </div>

                <div className="action-row">
                  <button className="btn" disabled>
                    Проверить обновления
                  </button>
                  <span className="soon">после установщика</span>
                </div>

                <p className="section-note">
                  Инсталлятор NSIS/MSI, подпись и автообновление появятся на
                  этапе релиза. Установка — только по кнопке и с показом
                  изменений.
                </p>
              </Section>
            )}

            {section === 'about' && (
              <Section title="О программе">
                <div className="about">
                  <img className="about-logo" src="/logo-mark.svg" alt="" />
                  <div className="about-copy">
                    <div className="about-title">Corax</div>
                    <p>
                      Локальный агент с вороной-фамильяром. Rust и Tauri, один
                      процесс, никакого Electron.
                    </p>
                    <div className="about-meta">
                      версия {version ?? '0.1.0'} · MIT
                    </div>
                    <div className="about-meta">шлюз 127.0.0.1:8787</div>
                    <a
                      className="about-link"
                      href="https://github.com/kyka-zavr/corax"
                      target="_blank"
                      rel="noreferrer"
                    >
                      github.com/kyka-zavr/corax
                    </a>
                  </div>
                </div>
              </Section>
            )}
          </div>
        </div>

        <div className="modal-actions">
          <span className="modal-hint">
            Изменения применяются после сохранения
          </span>
          <button className="btn" onClick={onClose}>
            Закрыть
          </button>
          <button
            className="btn primary"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? 'Сохраняю…' : 'Сохранить'}
          </button>
        </div>
      </div>
    </div>
  );
}
