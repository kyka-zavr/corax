import { useEffect, useRef, useState } from 'react';
import {
  checkHealth,
  getModels,
  getPersonas,
  streamChat,
  type PersonaCard,
  type Profile,
} from './api';

type Msg = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  streaming?: boolean;
  error?: string;
};

const SUGGESTIONS = [
  'Что ты умеешь?',
  'Проверь локальную модель',
  'Напиши план на день',
];

const STORAGE_KEY = 'corax.session.v1';

const FALLBACK_PERSONAS: PersonaCard[] = [
  { id: 'lenore', name: 'Lenore' },
  { id: 'operator', name: 'Operator' },
];

/** Minimal inline markdown: bold, italic, code. No dependencies. */
function Formatted({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\n]+\*)/g);
  return (
    <>
      {parts.map((part, index) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return <strong key={index}>{part.slice(2, -2)}</strong>;
        }
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
          return <code key={index}>{part.slice(1, -1)}</code>;
        }
        if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
          return <em key={index}>{part.slice(1, -1)}</em>;
        }
        return <span key={index}>{part}</span>;
      })}
    </>
  );
}

export default function App() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [personas, setPersonas] = useState<PersonaCard[]>([]);
  const [profile, setProfile] = useState('corax/chat');
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState<boolean | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const stickRef = useRef(true);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { messages?: Msg[]; profile?: string };
      if (Array.isArray(saved.messages)) {
        setMessages(saved.messages.map((message) => ({ ...message, streaming: false })));
      }
      if (typeof saved.profile === 'string' && saved.profile) {
        setProfile(saved.profile);
      }
    } catch {
      // corrupted storage is not fatal
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ messages: messages.slice(-200), profile }),
        );
      } catch {
        // storage may be unavailable
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [messages, profile]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      getModels(),
      checkHealth(),
      getPersonas().catch(() => ({ cards: [], modes: [] })),
    ])
      .then(([list, ok, registry]) => {
        if (!alive) return;
        setProfiles(list);
        setOnline(ok);
        setPersonas(registry.cards);
        if (list.length && !list.some((item) => item.id === profile)) {
          setProfile(list[0].id);
        }
      })
      .catch(() => alive && setOnline(false));
    taRef.current?.focus();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const scroll = () => {
      if (stickRef.current) el.scrollTop = el.scrollHeight;
    };

    scroll();
    // Fonts and layout settle after paint; re-pin a few times.
    const timers = [60, 180, 360].map((ms) => setTimeout(scroll, ms));
    return () => timers.forEach(clearTimeout);
  }, [messages]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (stickRef.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickRef.current = distance < 80;
  }

  function grow(el: HTMLTextAreaElement) {
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }

  async function send(text?: string) {
    const content = (text ?? input).trim();
    if (!content || busy) return;

    setInput('');
    stickRef.current = true;
    const user: Msg = { id: crypto.randomUUID(), role: 'user', content };
    const assistantId = crypto.randomUUID();
    const history = [...messages, user];

    setMessages([...history, { id: assistantId, role: 'assistant', content: '', streaming: true }]);
    setBusy(true);
    setElapsed(null);

    const started = performance.now();
    const controller = new AbortController();
    abortRef.current = controller;

    let acc = '';
    let reasoning = '';

    try {
      await streamChat(
        {
          model: profile,
          messages: history.map((message) => ({ role: message.role, content: message.content })),
          signal: controller.signal,
        },
        {
          onToken: (token) => {
            acc += token;
            setMessages((current) =>
              current.map((message) =>
                message.id === assistantId ? { ...message, content: acc } : message,
              ),
            );
          },
          onReasoning: (token) => {
            reasoning += token;
            setMessages((current) =>
              current.map((message) =>
                message.id === assistantId ? { ...message, reasoning } : message,
              ),
            );
          },
          onDone: () => {},
          onError: (error) => {
            setMessages((current) =>
              current.map((message) =>
                message.id === assistantId ? { ...message, error } : message,
              ),
            );
          },
        },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/abort/i.test(message)) {
        setMessages((current) =>
          current.map((item) =>
            item.id === assistantId ? { ...item, error: message } : item,
          ),
        );
      }
    } finally {
      setMessages((current) =>
        current.map((item) =>
          item.id === assistantId ? { ...item, streaming: false } : item,
        ),
      );
      setBusy(false);
      setElapsed(Math.round(performance.now() - started));
      abortRef.current = null;
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  function reset() {
    abortRef.current?.abort();
    setMessages([]);
    setElapsed(null);
    setInput('');
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    taRef.current?.focus();
  }

  const activeProfile = profiles.find((item) => item.id === profile);
  const isOperator = profile === 'corax/code' || profile === 'corax/code-deep';
  const persona = isOperator
    ? {
        name: 'Operator',
        tagline: 'Рабочий режим. Коротко, по делу, без характера.',
      }
    : {
        name: 'Lenore',
        tagline:
          'Ворона, которая живёт на твоём ПК. Говорит прямо, приносит полезное, не притворяется человеком.',
      };

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <div className="mark">CORAX</div>
          <div className="name">Lenore</div>
          <div className="sub">v0.1 · local first</div>
        </div>

        <button className="new" onClick={reset}>
          <span>+</span> Новый разговор
        </button>

        <div className="block">
          <div className="label">Профиль</div>
          <select
            className="select"
            value={profile}
            onChange={(event) => setProfile(event.target.value)}
          >
            {(profiles.length ? profiles : [{ id: 'corax/chat' } as Profile]).map((item) => (
              <option key={item.id} value={item.id}>
                {item.id.replace('corax/', '')}
              </option>
            ))}
          </select>
          {activeProfile?.description && (
            <p className="desc">{activeProfile.description}</p>
          )}
        </div>

        <div className="block">
          <div className="label">Персонажи</div>
          <div className="models">
            {(personas.length ? personas : FALLBACK_PERSONAS).map((card) => {
              const active = (isOperator ? 'operator' : 'lenore') === card.id;
              return (
                <button
                  key={card.id}
                  className={`model ${active ? 'on' : ''}`}
                  onClick={() =>
                    setProfile(card.id === 'operator' ? 'corax/code' : 'corax/chat')
                  }
                  title={card.description}
                >
                  <span className="model-dot" />
                  <span className="model-id">{card.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="block grow-list">
          <div className="label">Модели</div>
          <div className="models">
            {profiles.map((item) => (
              <button
                key={item.id}
                className={`model ${item.id === profile ? 'on' : ''}`}
                onClick={() => setProfile(item.id)}
              >
                <span className="model-dot" />
                <span className="model-id">{item.id.replace('corax/', '')}</span>
              </button>
            ))}
            {!profiles.length && <div className="muted tiny">шлюз не отвечает</div>}
          </div>
        </div>

        <div className="rail-foot">
          <div>ворона, которая выбрала тебя</div>
        </div>
      </aside>

      <main className="chat">
        <header className="chat-head">
          <div className="chat-title">{persona.name}</div>
          <div className="status">
            <span className={`dot ${online ? 'on' : online === false ? 'off' : ''}`} />
            <span>{online ? 'gateway' : online === false ? 'offline' : 'connecting'}</span>
            <span className="sep">/</span>
            <span>{profile.replace('corax/', '')}</span>
          </div>
          <button className="ghost" onClick={reset}>
            Очистить
          </button>
        </header>

        <div className="messages" ref={scrollRef} onScroll={handleScroll}>
          {!messages.length ? (
            <div className="empty">
              <svg viewBox="0 0 120 120" aria-hidden="true">
                <circle cx="60" cy="60" r="44" fill="none" stroke="currentColor" strokeWidth="1" />
                <ellipse cx="60" cy="60" rx="9" ry="21" fill="currentColor" />
                <circle cx="60" cy="60" r="3.5" fill="#0A0A0B" />
              </svg>
              <h1>{persona.name}</h1>
              <p>{persona.tagline}</p>
              <div className="chips">
                {SUGGESTIONS.map((item) => (
                  <button key={item} className="chip" onClick={() => void send(item)}>
                    {item}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="thread">
              {messages.map((message) => (
                <article key={message.id} className="msg" data-role={message.role}>
                  <div className="msg-label">
                    {message.role === 'assistant' ? 'Lenore' : 'ты'}
                  </div>
                  <div className="msg-main">
                    {message.reasoning && (
                      <details className="reasoning">
                        <summary>размышления</summary>
                        <pre>{message.reasoning}</pre>
                      </details>
                    )}
                    <div className="msg-body">
                      <Formatted text={message.content} />
                      {message.streaming && <span className="caret" />}
                    </div>
                    {message.error && <div className="msg-error">{message.error}</div>}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        <footer className="composer">
          <div className="composer-inner">
            <textarea
              ref={taRef}
              value={input}
              placeholder="Скажи что-нибудь…"
              rows={1}
              onChange={(event) => {
                setInput(event.target.value);
                grow(event.target);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void send();
                }
              }}
            />
            <div className="composer-bar">
              <div className="hint">Enter — отправить · Shift+Enter — новая строка</div>
              <div className="actions">
                {busy && (
                  <button className="btn danger" onClick={stop}>
                    Стоп
                  </button>
                )}
                <button
                  className="btn primary"
                  disabled={!input.trim() || busy}
                  onClick={() => void send()}
                >
                  Отправить
                </button>
              </div>
            </div>
          </div>
        </footer>
      </main>

      <aside className="side">
        <div className="block">
          <div className="label">Сессия</div>
          <div className="kv">
            <span>модель</span>
            <b>{profile.replace('corax/', '')}</b>
          </div>
          <div className="kv">
            <span>сообщений</span>
            <b>{messages.length}</b>
          </div>
          <div className="kv">
            <span>последний ответ</span>
            <b>{elapsed === null ? '—' : `${elapsed} мс`}</b>
          </div>
          <div className="kv">
            <span>контекст</span>
            <b>{activeProfile?.context_length ? `${Math.round(activeProfile.context_length / 1000)}k` : '—'}</b>
          </div>
        </div>

        <div className="block">
          <div className="label">Клавиши</div>
          <div className="kv"><span>отправить</span><b>Enter</b></div>
          <div className="kv"><span>новая строка</span><b>Shift+Enter</b></div>
          <div className="kv"><span>остановить</span><b>Стоп</b></div>
        </div>

        <div className="block">
          <div className="label">Скоро</div>
          <div className="muted tiny lines">
            гнездо<br />
            проактивные сообщения<br />
            карточки персонажей<br />
            пет
          </div>
        </div>

        <div className="rail-foot">
          <div>монохром · полутон ·<br />один персонаж, много тел</div>
        </div>
      </aside>
    </div>
  );
}
