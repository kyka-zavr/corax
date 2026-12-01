import { useEffect, useRef, useState } from 'react';
import {
  checkHealth,
  createSession,
  getModels,
  getPersonas,
  getSessionMessages,
  listSessions,
  streamChat,
  type PersonaCard,
  type Profile,
  type Session,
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
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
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
    let alive = true;

    (async () => {
      try {
        const [list, ok, registry, storedSessions] = await Promise.all([
          getModels(),
          checkHealth(),
          getPersonas().catch(() => ({ cards: [], modes: [] })),
          listSessions().catch(() => []),
        ]);
        if (!alive) return;

        setProfiles(list);
        setOnline(ok);
        setPersonas(registry.cards);
        if (list.length && !list.some((item) => item.id === profile)) {
          setProfile(list[0].id);
        }

        let stored = storedSessions;
        let active = stored[0];
        if (!active) {
          active = await createSession('Новый разговор');
          stored = [active];
        }
        if (!alive) return;

        setSessions(stored);
        setSessionId(active.id);

        const history = await getSessionMessages(active.id);
        if (!alive) return;
        setMessages(
          history
            .filter((message) => message.role === 'user' || message.role === 'assistant')
            .map((message) => ({
              id: message.id,
              role: message.role as 'user' | 'assistant',
              content: message.content,
            })),
        );
      } catch {
        if (alive) setOnline(false);
      }
    })();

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

    let activeSession = sessionId;
    if (!activeSession) {
      try {
        const created = await createSession('Новый разговор');
        activeSession = created.id;
        setSessionId(created.id);
        setSessions((current) => [created, ...current]);
      } catch {
        // chat still works without persistence
      }
    }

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
          sessionId: activeSession ?? undefined,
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
      listSessions().then(setSessions).catch(() => {});
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  async function openSession(id: string) {
    abortRef.current?.abort();
    setSessionId(id);
    setElapsed(null);
    setInput('');
    try {
      const history = await getSessionMessages(id);
      setMessages(
        history
          .filter((message) => message.role === 'user' || message.role === 'assistant')
          .map((message) => ({
            id: message.id,
            role: message.role as 'user' | 'assistant',
            content: message.content,
          })),
      );
    } catch {
      setMessages([]);
    }
    stickRef.current = true;
    taRef.current?.focus();
  }

  async function newSession() {
    abortRef.current?.abort();
    setMessages([]);
    setElapsed(null);
    setInput('');
    try {
      const created = await createSession('Новый разговор');
      setSessions((current) => [created, ...current]);
      setSessionId(created.id);
    } catch {
      setSessionId(null);
    }
    stickRef.current = true;
    taRef.current?.focus();
  }

  const activeProfile = profiles.find((item) => item.id === profile);
  const isOperator = profile === 'corax/code' || profile === 'corax/code-deep';
  const personaName = isOperator ? 'Operator' : 'Lenore';

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <img className="brand-logo" src="/logo-mark.svg" alt="" />
          <div className="brand-text">
            <div className="mark">CORAX</div>
            <div className="name">Lenore</div>
            <div className="sub">v0.1 · local first</div>
          </div>
        </div>

        <button className="new" onClick={() => void newSession()}>
          <span>+</span> Новый разговор
        </button>

        <div className="block">
          <div className="label">История</div>
          <div className="models">
            {sessions.slice(0, 6).map((session) => (
              <button
                key={session.id}
                className={`model ${session.id === sessionId ? 'on' : ''}`}
                onClick={() => void openSession(session.id)}
                title={session.title}
              >
                <span className="model-dot" />
                <span className="model-id">{session.title}</span>
              </button>
            ))}
            {!sessions.length && <div className="muted tiny">пока пусто</div>}
          </div>
        </div>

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
      </aside>

      <main className="chat">
        <header className="chat-head">
          <div className="chat-title">{personaName}</div>
          <div className="status">
            <span className={`dot ${online ? 'on' : online === false ? 'off' : ''}`} />
            <span>{online ? 'gateway' : online === false ? 'offline' : 'connecting'}</span>
            <span className="sep">/</span>
            <span>{profile.replace('corax/', '')}</span>
          </div>
          <button className="ghost" onClick={() => void newSession()}>
            Новый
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
              <h1>{personaName}</h1>
              <p>Прямо, коротко, по делу.</p>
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

        <div className="rail-foot">
          <div>corax</div>
        </div>
      </aside>
    </div>
  );
}
