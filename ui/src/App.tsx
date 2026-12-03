import { useEffect, useRef, useState } from 'react';
import {
  approveAgent,
  cancelAgent,
  checkHealth,
  createSession,
  getModels,
  getPersonas,
  getSessionMessages,
  getSettings,
  listSessions,
  runAgent,
  saveSettings,
  streamChat,
  type PersonaCard,
  type Profile,
  type Session,
} from './api';

type ToolState = {
  name: string;
  args: string;
  result?: string;
  ok?: boolean;
};

type ApprovalState = {
  id: string;
  tool: string;
  args: string;
  status: 'pending' | 'allowed' | 'denied';
};

type Msg = {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'approval';
  content: string;
  reasoning?: string;
  streaming?: boolean;
  error?: string;
  tool?: ToolState;
  approval?: ApprovalState;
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
  const [mode, setMode] = useState<'chat' | 'agent'>('chat');
  const [cwd, setCwd] = useState('C:\\C-Projects');
  const [allowWrites, setAllowWrites] = useState(false);
  const [autoApprove, setAutoApprove] = useState(false);
  const [maxSteps, setMaxSteps] = useState(12);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState<boolean | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const stickRef = useRef(true);
  const pendingToolsRef = useRef<string[]>([]);

  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        const [list, ok, registry, storedSessions, saved] = await Promise.all([
          getModels(),
          checkHealth(),
          getPersonas().catch(() => ({ cards: [], modes: [] })),
          listSessions().catch(() => []),
          getSettings().catch(() => null),
        ]);
        if (!alive) return;

        setProfiles(list);
        setOnline(ok);
        setPersonas(registry.cards);

        if (saved) {
          setCwd(saved.agent.cwd);
          setAllowWrites(saved.agent.allow_writes);
          setAutoApprove(saved.agent.auto_approve);
          setMaxSteps(saved.agent.max_steps);
        }

        const preferred = saved?.models.default_profile ?? profile;
        if (list.length && !list.some((item) => item.id === preferred)) {
          setProfile(list[0].id);
        } else {
          setProfile(preferred);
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

    if (mode === 'agent') {
      await sendAgent(content);
      return;
    }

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
          messages: history
            .filter((message) => message.role === 'user' || message.role === 'assistant')
            .map((message) => ({
              role: message.role as 'user' | 'assistant',
              content: message.content,
            })),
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
    if (mode === 'agent') void cancelAgent();
    abortRef.current?.abort();
  }

  async function sendAgent(content: string) {
    let activeSession = sessionId;
    if (!activeSession) {
      try {
        const created = await createSession('Новый разговор');
        activeSession = created.id;
        setSessionId(created.id);
        setSessions((current) => [created, ...current]);
      } catch {
        // keep going without persistence
      }
    }

    setInput('');
    stickRef.current = true;
    pendingToolsRef.current = [];

    const user: Msg = { id: crypto.randomUUID(), role: 'user', content };
    setMessages((current) => [...current, user]);

    setBusy(true);
    setElapsed(null);

    const started = performance.now();
    const controller = new AbortController();
    abortRef.current = controller;

    const assistantId = crypto.randomUUID();
    let answered = false;
    let stopped = false;

    try {
      await runAgent(
        {
          task: content,
          sessionId: activeSession ?? undefined,
          cwd,
          model: profile,
          allowWrites,
          autoApprove,
          maxSteps,
          signal: controller.signal,
        },
        (event) => {
          if (event.type === 'tool_call') {
            const id = crypto.randomUUID();
            pendingToolsRef.current.push(id);
            setMessages((current) => [
              ...current,
              {
                id,
                role: 'tool',
                content: '',
                tool: {
                  name: event.tool,
                  args: JSON.stringify(event.args, null, 2),
                },
              },
            ]);
          } else if (event.type === 'tool_result') {
            const toolId = pendingToolsRef.current.shift();
            if (toolId) {
              setMessages((current) =>
                current.map((message) =>
                  message.id === toolId && message.tool
                    ? {
                        ...message,
                        tool: {
                          ...message.tool,
                          result: event.result,
                          ok: event.ok,
                        },
                      }
                    : message,
                ),
              );
            }
          } else if (event.type === 'approval_required') {
            setMessages((current) => [
              ...current,
              {
                id: crypto.randomUUID(),
                role: 'approval',
                content: '',
                approval: {
                  id: event.id,
                  tool: event.tool,
                  args: JSON.stringify(event.args, null, 2),
                  status: 'pending',
                },
              },
            ]);
          } else if (event.type === 'answer') {
            answered = true;
            setMessages((current) => [
              ...current,
              { id: assistantId, role: 'assistant', content: event.text },
            ]);
          } else if (event.type === 'error') {
            answered = true;
            setMessages((current) => [
              ...current,
              { id: assistantId, role: 'assistant', content: '', error: event.message },
            ]);
          }
        },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/abort/i.test(message)) {
        stopped = true;
      } else {
        answered = true;
        setMessages((current) => [
          ...current,
          { id: assistantId, role: 'assistant', content: '', error: message },
        ]);
      }
    } finally {
      if (!answered && !stopped) {
        setMessages((current) => [
          ...current,
          {
            id: assistantId,
            role: 'assistant',
            content: '',
            error: 'агент завершился без ответа',
          },
        ]);
      }
      setBusy(false);
      setElapsed(Math.round(performance.now() - started));
      abortRef.current = null;
      listSessions().then(setSessions).catch(() => {});
    }
  }

  async function decide(id: string, allow: boolean) {
    const ok = await approveAgent(id, allow).catch(() => false);
    setMessages((current) =>
      current.map((message) =>
        message.approval?.id === id
          ? {
              ...message,
              approval: {
                ...message.approval,
                status: allow && ok ? 'allowed' : 'denied',
              },
            }
          : message,
      ),
    );
  }

  async function openSession(id: string) {
    abortRef.current?.abort();
    pendingToolsRef.current = [];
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

  async function saveSettingsForm() {
    const next = {
      agent: {
        cwd,
        allow_writes: allowWrites,
        auto_approve: autoApprove,
        max_steps: maxSteps,
      },
      models: { default_profile: profile },
    };
    await saveSettings(next).catch(() => false);
    setSettingsOpen(false);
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
          <div className="mode-switch">
            <button className={mode === 'chat' ? 'on' : ''} onClick={() => setMode('chat')}>
              Чат
            </button>
            <button className={mode === 'agent' ? 'on' : ''} onClick={() => setMode('agent')}>
              Агент
            </button>
          </div>
          <button className="ghost" onClick={() => setSettingsOpen(true)} title="Настройки">
            ⚙
          </button>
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
              {messages.map((message) => {
                const label =
                  message.role === 'assistant'
                    ? personaName
                    : message.role === 'user'
                      ? 'ты'
                      : message.role === 'tool'
                        ? 'tool'
                        : 'ask';

                return (
                  <article key={message.id} className="msg" data-role={message.role}>
                    <div className="msg-label">{label}</div>
                    <div className="msg-main">
                      {message.role === 'tool' && message.tool ? (
                        <div className="tool-card">
                          <div className="tool-head">
                            <span className="tool-name">{message.tool.name}</span>
                            <span
                              className={`tool-status ${
                                message.tool.ok === undefined
                                  ? 'running'
                                  : message.tool.ok
                                    ? 'ok'
                                    : 'err'
                              }`}
                            >
                              {message.tool.ok === undefined
                                ? 'running'
                                : message.tool.ok
                                  ? 'ok'
                                  : 'error'}
                            </span>
                          </div>
                          <pre className="tool-args">{message.tool.args}</pre>
                          {message.tool.result && (
                            <pre className={`tool-result ${message.tool.ok ? 'ok' : 'err'}`}>
                              {message.tool.result}
                            </pre>
                          )}
                        </div>
                      ) : message.role === 'approval' && message.approval ? (
                        <div className="approval-card">
                          <div className="tool-head">
                            <span className="tool-name">{message.approval.tool}</span>
                            <span className="tool-status pending">approval</span>
                          </div>
                          <pre className="tool-args">{message.approval.args}</pre>
                          {message.approval.status === 'pending' ? (
                            <div className="approval-actions">
                              <button
                                className="btn primary"
                                onClick={() => void decide(message.approval!.id, true)}
                              >
                                Разрешить
                              </button>
                              <button
                                className="btn danger"
                                onClick={() => void decide(message.approval!.id, false)}
                              >
                                Отклонить
                              </button>
                            </div>
                          ) : (
                            <div className={`approval-result ${message.approval.status}`}>
                              {message.approval.status === 'allowed' ? 'разрешено' : 'отклонено'}
                            </div>
                          )}
                        </div>
                      ) : (
                        <>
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
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
              {busy && mode === 'agent' && <div className="agent-working">работаю…</div>}
            </div>
          )}
        </div>

        <footer className="composer">
          {mode === 'agent' && (
            <div className="agent-bar">
              <label className="agent-field">
                <span>папка</span>
                <input
                  value={cwd}
                  onChange={(event) => setCwd(event.target.value)}
                  spellCheck={false}
                />
              </label>
              <label className="agent-check">
                <input
                  type="checkbox"
                  checked={allowWrites}
                  onChange={(event) => setAllowWrites(event.target.checked)}
                />
                изменения
              </label>
              {!allowWrites && <span className="agent-note">только чтение</span>}
              {autoApprove && allowWrites && (
                <span className="agent-note" style={{ color: 'var(--accent)' }}>
                  полный доступ
                </span>
              )}
            </div>
          )}
          <div className="composer-inner">
            <textarea
              ref={taRef}
              value={input}
              placeholder={mode === 'agent' ? 'Задача для агента…' : 'Скажи что-нибудь…'}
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

      {settingsOpen && (
        <div className="modal-backdrop" onClick={() => setSettingsOpen(false)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div className="modal-title">Настройки</div>
              <button className="ghost" onClick={() => setSettingsOpen(false)}>
                ×
              </button>
            </div>

            <div className="modal-body">
              <div className="label">Агент</div>

              <label className="setting">
                <span>рабочая папка</span>
                <input
                  value={cwd}
                  onChange={(event) => setCwd(event.target.value)}
                  spellCheck={false}
                />
              </label>

              <label className="check">
                <input
                  type="checkbox"
                  checked={allowWrites}
                  onChange={(event) => setAllowWrites(event.target.checked)}
                />
                разрешить изменения
              </label>

              <label className="check">
                <input
                  type="checkbox"
                  checked={autoApprove}
                  onChange={(event) => {
                    setAutoApprove(event.target.checked);
                    if (event.target.checked) setAllowWrites(true);
                  }}
                />
                полный доступ — без подтверждений
              </label>

              <label className="setting">
                <span>лимит шагов</span>
                <input
                  type="number"
                  min={1}
                  max={40}
                  value={maxSteps}
                  onChange={(event) => setMaxSteps(Number(event.target.value) || 12)}
                />
              </label>

              <div className="label">Профиль по умолчанию</div>
              <select
                className="select"
                value={profile}
                onChange={(event) => setProfile(event.target.value)}
              >
                {profiles.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id.replace('corax/', '')}
                  </option>
                ))}
              </select>

              <p className="modal-note">
                «Полный доступ» отключает approval-карточки: агент пишет и запускает команды
                без вопросов. Включай осознанно.
              </p>
            </div>

            <div className="modal-actions">
              <button className="btn" onClick={() => setSettingsOpen(false)}>
                Отмена
              </button>
              <button className="btn primary" onClick={() => void saveSettingsForm()}>
                Сохранить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
