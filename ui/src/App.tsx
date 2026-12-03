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

type DropdownOption = {
  value: string;
  label: string;
  note?: string;
};

function Dropdown({
  value,
  options,
  onChange,
  title,
  className = '',
  placement = 'bottom',
}: {
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  title?: string;
  className?: string;
  placement?: 'top' | 'bottom';
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onPointer = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const current = options.find((option) => option.value === value);

  return (
    <div className={`dropdown ${className}`} ref={ref}>
      <button
        type="button"
        className={`dropdown-trigger ${open ? 'open' : ''}`}
        onClick={() => setOpen((state) => !state)}
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="dropdown-label">{current?.label ?? value}</span>
        <svg
          className="chevron"
          viewBox="0 0 12 12"
          width="10"
          height="10"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
        >
          <path d="M2 4.5 6 8.5 10 4.5" />
        </svg>
      </button>

      {open && (
        <div
          className={`dropdown-menu ${placement === 'top' ? 'top' : 'bottom'}`}
          role="listbox"
        >
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={option.value === value}
              className={`dropdown-item ${option.value === value ? 'on' : ''}`}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
            >
              <span>{option.label}</span>
              {option.note && <small>{option.note}</small>}
              {option.value === value && <span className="dropdown-check">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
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
  const [accessMode, setAccessMode] = useState<'ask' | 'auto' | 'full'>('ask');
  const [maxSteps, setMaxSteps] = useState(12);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const [booting, setBooting] = useState(true);
  const [splashOut, setSplashOut] = useState(false);

  const allowWrites = true;
  const autoApprove = accessMode !== 'ask';
  const fullAccess = accessMode === 'full';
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
  const fileRef = useRef<HTMLInputElement>(null);
  const voiceRef = useRef<any>(null);
  const bootStarted = useRef(performance.now());
  const autoScrollRef = useRef(false);
  const lastCountRef = useRef(0);

  function finishBoot() {
    const elapsed = performance.now() - bootStarted.current;
    const wait = Math.max(0, 850 - elapsed);
    window.setTimeout(() => {
      setSplashOut(true);
      window.setTimeout(() => setBooting(false), 420);
    }, wait);
  }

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
          setMaxSteps(saved.agent.max_steps);
          setAccessMode(
            saved.agent.full_access
              ? 'full'
              : saved.agent.auto_approve
                ? 'auto'
                : 'ask',
          );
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
    })().finally(() => finishBoot());

    taRef.current?.focus();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const smooth = messages.length !== lastCountRef.current;
    lastCountRef.current = messages.length;

    const scroll = () => {
      if (!stickRef.current) return;
      autoScrollRef.current = true;
      el.scrollTo({
        top: el.scrollHeight,
        behavior: smooth ? 'smooth' : 'auto',
      });
      window.setTimeout(() => {
        autoScrollRef.current = false;
      }, smooth ? 480 : 40);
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
    if (autoScrollRef.current) return;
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
          fullAccess,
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
        allow_writes: true,
        auto_approve: autoApprove,
        full_access: fullAccess,
        max_steps: maxSteps,
      },
      models: { default_profile: profile },
    };
    await saveSettings(next).catch(() => false);
    setSettingsOpen(false);
  }

  function modelLabel(id: string) {
    switch (id) {
      case 'corax/fast':
        return 'Fast · лёгкое';
      case 'corax/chat':
        return 'DeepSeek Flash · обычное';
      case 'corax/code':
        return 'DeepSeek Code · быстрое';
      case 'corax/code-deep':
        return 'DeepSeek Pro · высокое';
      case 'corax/raw':
        return 'Local 8B · без фильтров';
      default:
        return id.replace('corax/', '');
    }
  }

  function startVoice() {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: '',
          error: 'голосовой ввод в этом окне недоступен',
        },
      ]);
      return;
    }

    if (voiceRef.current) {
      voiceRef.current.stop();
      voiceRef.current = null;
      setVoiceOn(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'ru-RU';
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.onresult = (event: any) => {
      let text = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        if (event.results[i].isFinal) text += event.results[i][0].transcript;
      }
      setInput((value) => `${value}${value ? ' ' : ''}${text}`);
    };
    recognition.onend = () => {
      voiceRef.current = null;
      setVoiceOn(false);
    };
    recognition.onerror = () => {
      voiceRef.current = null;
      setVoiceOn(false);
    };
    recognition.start();
    voiceRef.current = recognition;
    setVoiceOn(true);
  }

  function attachFile(file?: File) {
    if (!file) return;
    setInput((value) => `${value}${value ? ' ' : ''}📎 ${file.name}`);
  }

  const activeProfile = profiles.find((item) => item.id === profile);
  const isOperator = profile === 'corax/code' || profile === 'corax/code-deep';
  const personaName = isOperator ? 'Operator' : 'Lenore';

  return (
    <div className={`app ${railCollapsed ? 'rail-collapsed' : ''}`}>
      {booting && (
        <div className={`splash ${splashOut ? 'out' : ''}`}>
          <img className="splash-logo" src="/logo-mark.svg" alt="" />
          <div className="splash-title">Lenore</div>
          <div className="splash-sub">CORAX</div>
          <div className="splash-line">
            <span />
          </div>
        </div>
      )}

            <aside className={`rail ${railCollapsed ? 'collapsed' : ''}`}>
        <div className="rail-head">
          <img className="brand-logo" src="/logo-mark.svg" alt="" />
          {!railCollapsed && (
            <div className="brand-text">
              <div className="mark">CORAX</div>
              <div className="name">Lenore</div>
            </div>
          )}
        </div>

        <button className="new" onClick={() => void newSession()} title="Новый разговор">
          <span>+</span>
          {!railCollapsed && <span>Новый разговор</span>}
        </button>

        {!railCollapsed && (
          <div className="block grow-list">
            <div className="label">История</div>
            <div className="models">
              {sessions.slice(0, 12).map((session) => (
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
        )}
      </aside>

      <main className="chat">
        <header className="chat-head">
          <button
            className="ghost rail-btn"
            onClick={() => setRailCollapsed((value) => !value)}
            title={railCollapsed ? 'Показать историю' : 'Скрыть историю'}
          >
            {railCollapsed ? '»' : '«'}
          </button>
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
          <div className="composer-panel">
            <textarea
              ref={taRef}
              value={input}
              placeholder={mode === 'agent' ? 'Задача для агента…' : 'Напиши сообщение…'}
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
            <div className="composer-tools">
              <div className="tools-left">
                <button
                  className="icon-btn"
                  title="Добавить файл"
                  onClick={() => fileRef.current?.click()}
                >
                  +
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  hidden
                  onChange={(event) => {
                    attachFile(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
                <Dropdown
                  className="access-dropdown"
                  value={accessMode}
                  onChange={(value) =>
                    setAccessMode(value as 'ask' | 'auto' | 'full')
                  }
                  title="Доступ агента"
                  placement="top"
                  options={[
                    { value: 'ask', label: 'Спрашивать', note: 'подтверждение' },
                    { value: 'auto', label: 'Подтверждать за меня', note: 'кроме shell' },
                    { value: 'full', label: 'Полный доступ', note: 'без вопросов' },
                  ]}
                />
              </div>

              <div className="tools-right">
                <Dropdown
                  className="model-dropdown"
                  value={profile}
                  onChange={setProfile}
                  title="Модель и качество"
                  placement="top"
                  options={profiles.map((item) => ({
                    value: item.id,
                    label: modelLabel(item.id),
                  }))}
                />

                <button
                  className={`icon-btn ${voiceOn ? 'on' : ''}`}
                  title="Голосовой ввод"
                  onClick={startVoice}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="14"
                    height="14"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  >
                    <rect x="9" y="3" width="6" height="11" rx="3" />
                    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                  </svg>
                </button>

                <button
                  className="send-btn"
                  disabled={!input.trim() && !busy}
                  onClick={() => (busy ? stop() : void send())}
                  title={busy ? 'Остановить' : 'Отправить'}
                >
                  {busy ? '■' : '↑'}
                </button>
              </div>
            </div>
          </div>
        </footer>
      </main>

      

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

              <div className="label">Доступ агента</div>
              <select
                className="select"
                value={accessMode}
                onChange={(event) =>
                  setAccessMode(event.target.value as 'ask' | 'auto' | 'full')
                }
              >
                <option value="ask">Спрашивать подтверждение</option>
                <option value="auto">Подтверждать за меня</option>
                <option value="full">Полный доступ</option>
              </select>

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
              <Dropdown
                className="settings-dropdown"
                value={profile}
                onChange={setProfile}
                placement="top"
                options={profiles.map((item) => ({
                  value: item.id,
                  label: modelLabel(item.id),
                }))}
              />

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
