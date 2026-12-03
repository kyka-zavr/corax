import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { PersonaCard, Profile } from './api';
import { Dropdown } from './Dropdown';
import { modelLabel } from './labels';
import { ACCENTS, applyAccent, saveAccent, savedAccent } from './theme';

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
  version?: string;
  onClose: () => void;
  onSave: () => Promise<void> | void;
};

const SECTIONS = [
  { id: 'general', label: 'Общие' },
  { id: 'models', label: 'Модели' },
  { id: 'local', label: 'Локальные модели' },
  { id: 'persona', label: 'Персона' },
  { id: 'appearance', label: 'Внешний вид' },
  { id: 'data', label: 'Данные' },
  { id: 'keys', label: 'Горячие клавиши' },
  { id: 'about', label: 'О программе' },
] as const;

type SectionId = (typeof SECTIONS)[number]['id'];

function Section({
  title,
  desc,
  children,
}: {
  title: string;
  desc?: string;
  children: ReactNode;
}) {
  return (
    <section className="settings-section">
      <header className="settings-section-head">
        <h3>{title}</h3>
        {desc && <p>{desc}</p>}
      </header>
      <div className="settings-section-body">{children}</div>
    </section>
  );
}

const ACCESS_OPTIONS = [
  { value: 'ask', label: 'Спрашивать', note: 'подтверждение' },
  { value: 'auto', label: 'Подтверждать за меня', note: 'кроме shell' },
  { value: 'full', label: 'Полный доступ', note: 'без вопросов' },
];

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
  version,
  onClose,
  onSave,
}: Props) {
  const [section, setSection] = useState<SectionId>('general');
  const [accent, setAccent] = useState(() => savedAccent() ?? ACCENTS[0].value);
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
              <Section
                title="Общие"
                desc="Как агент работает на этой машине."
              >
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
                  upstream показаны из маршрутизации шлюза.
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
                    <code>models\</code>. Управление загрузкой и выгрузкой
                    появится позже.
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
                <p className="section-note">
                  Персоны заданы файлами реестра. Переключение и редактирование
                  из интерфейса появятся позже.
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
                <p className="section-note">
                  Акцент сохраняется локально и применяется сразу. Тема — только
                  тёмная.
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
                </div>
                <p className="section-note">
                  Очистка истории, импорт и экспорт появятся в следующем
                  обновлении.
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
                    ['Ctrl + R', 'перезагрузить интерфейс'],
                  ].map(([keys, action]) => (
                    <div key={keys} className="key-row">
                      <kbd>{keys}</kbd>
                      <span>{action}</span>
                    </div>
                  ))}
                </div>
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
          <span className="modal-hint">Изменения применяются после сохранения</span>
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
