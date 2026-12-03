import { useEffect, useRef, useState } from 'react';
import {
  approveAgent,
  cancelAgent,
  checkHealth,
  createSession,
  getHealth,
  getModels,
  getPersonas,
  getSessionMessages,
  getSettings,
  listSessions,
  mergeExtras,
  runAgent,
  saveSettings,
  streamChat,
  type PersonaCard,
  type Profile,
  type Session,
  type SettingsExtras,
} from './api';
import { Dropdown } from './Dropdown';
import { modelLabel } from './labels';
import { SettingsDialog } from './Settings';
import {
  applyAccent,
  applyDensity,
  applyMotion,
  savedAccent,
  savedDensity,
  savedMotion,
} from './theme';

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

type MdBlock =
  | { kind: 'p'; text: string }
  | { kind: 'h'; level: number; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'quote'; text: string }
  | { kind: 'code'; text: string };

/** Block-level markdown without a dependency: fences, headings, lists, quotes. */
function parseBlocks(source: string): MdBlock[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: MdBlock[] = [];
  let paragraph: string[] = [];
  let index = 0;

  const flush = () => {
    if (paragraph.length) {
      blocks.push({ kind: 'p', text: paragraph.join('\n') });
      paragraph = [];
    }
  };

  while (index < lines.length) {
    const line = lines[index];

    if (line.trimStart().startsWith('```')) {
      flush();
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].trimStart().startsWith('```')) {
        code.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push({ kind: 'code', text: code.join('\n') });
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({
        kind: 'h',
        level: heading[1].length,
        text: heading[2],
      });
      index += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      flush();
      const quoted: string[] = [];
      while (index < lines.length) {
        const match = /^>\s?(.*)$/.exec(lines[index]);
        if (!match) break;
        quoted.push(match[1]);
        index += 1;
      }
      blocks.push({ kind: 'quote', text: quoted.join('\n') });
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      flush();
      const items: string[] = [];
      while (index < lines.length && /^\s*[-*]\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\s*[-*]\s+/, ''));
        index += 1;
      }
      blocks.push({ kind: 'ul', items });
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      flush();
      const items: string[] = [];
      while (index < lines.length && /^\s*\d+[.)]\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\s*\d+[.)]\s+/, ''));
        index += 1;
      }
      blocks.push({ kind: 'ol', items });
      continue;
    }

    if (!line.trim()) {
      flush();
      index += 1;
      continue;
    }

    paragraph.push(line);
    index += 1;
  }

  flush();
  return blocks;
}

function Markdown({ text, streaming }: { text: string; streaming?: boolean }) {
  const blocks = parseBlocks(text);
  return (
    <div className="msg-body">
      {blocks.map((block, blockIndex) => {
        if (block.kind === 'code') {
          return (
            <pre key={blockIndex}>
              <code>{block.text}</code>
            </pre>
          );
        }
        if (block.kind === 'h') {
          if (block.level === 1) {
            return (
              <h3 key={blockIndex}>
                <Formatted text={block.text} />
              </h3>
            );
          }
          return (
            <h4 key={blockIndex}>
              <Formatted text={block.text} />
            </h4>
          );
        }
        if (block.kind === 'ul') {
          return (
            <ul key={blockIndex}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <Formatted text={item} />
                </li>
              ))}
            </ul>
          );
        }
        if (block.kind === 'ol') {
          return (
            <ol key={blockIndex}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <Formatted text={item} />
                </li>
              ))}
            </ol>
          );
        }
        if (block.kind === 'quote') {
          return (
            <blockquote key={blockIndex}>
              <Formatted text={block.text} />
            </blockquote>
          );
        }
        return (
          <p key={blockIndex}>
            <Formatted text={block.text} />
          </p>
        );
      })}
      {streaming && <span className="caret" />}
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
  const [localBase, setLocalBase] = useState<string | undefined>();
  const [deepseekReady, setDeepseekReady] = useState(false);
  const [version, setVersion] = useState<string | undefined>();
  const [extras, setExtras] = useState<SettingsExtras>(() => mergeExtras());
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [toast, setToast] = useState<{
    id: number;
    text: string;
    error?: boolean;
  } | null>(null);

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
  const toastTimer = useRef<number | null>(null);

  function showToast(text: string, error = false) {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, error });
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }

  function finishBoot() {
    const elapsed = performance.now() - bootStarted.current;
    const wait = Math.max(0, 850 - elapsed);
    window.setTimeout(() => {
      setSplashOut(true);
      window.setTimeout(() => setBooting(false), 420);
    }, wait);
  }

  useEffect(() => {
    const stored = savedAccent();
    if (stored) applyAccent(stored);
    applyMotion(savedMotion());
    applyDensity(savedDensity());
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        const [list, health, registry, storedSessions, saved] = await Promise.all([
          getModels(),
          getHealth().catch(() => null),
          getPersonas().catch(() => ({ cards: [], modes: [] })),
          listSessions().catch(() => []),
          getSettings().catch(() => null),
        ]);
        if (!alive) return;

        setProfiles(list);
        setOnline(Boolean(health?.ok));
        setLocalBase(health?.local_base);
        setDeepseekReady(Boolean(health?.deepseek_ready));
        setVersion(health?.version);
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
          setExtras(mergeExtras(saved));
        }

        const preferred = saved?.models.default_profile ?? profile;
        if (list.length && !list.some((item) => item.id === preferred)) {
          setProfile(list[0].id);
        } else {
          setProfile(preferred);
        }

        // Empty chats are not persisted: a session is created on the first message.
        const active = storedSessions[0];
        setSessions(storedSessions);
        setSessionId(active?.id ?? null);

        if (!active) {
          setMessages([]);
          return;
        }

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
        behavior: smooth && savedMotion() ? 'smooth' : 'auto',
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
    // Already on an empty chat: don't litter history with another one.
    if (!busy && !messages.length && sessionId) {
      setInput('');
      taRef.current?.focus();
      return;
    }

    abortRef.current?.abort();
    setMessages([]);
    setElapsed(null);
    setInput('');
    setSessionId(null);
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
      ...extras,
    };
    const saved = await saveSettings(next).catch(() => false);
    setSettingsOpen(false);
    showToast(
      saved ? 'Настройки сохранены' : 'Не удалось сохранить настройки',
      !saved,
    );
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
          <button
            className="ghost icon-ghost"
            onClick={() => setSettingsOpen(true)}
            title="Настройки"
            aria-label="Настройки"
          >
            <svg
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            >
              <path d="M4 7h9M18 7h2M4 17h2M11 17h9" />
              <circle cx="15.5" cy="7" r="2.4" />
              <circle cx="7.5" cy="17" r="2.4" />
            </svg>
          </button>
        </header>

        <div className="messages" ref={scrollRef} onScroll={handleScroll}>
          {!messages.length ? (
            <div className="empty">
              <img className="empty-logo" src="/logo-mark.svg" alt="" />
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
                          <Markdown
                            text={message.content}
                            streaming={message.streaming}
                          />
                          {message.error && (
                            <div className="msg-error">{message.error}</div>
                          )}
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
        <SettingsDialog
          cwd={cwd}
          setCwd={setCwd}
          accessMode={accessMode}
          setAccessMode={setAccessMode}
          maxSteps={maxSteps}
          setMaxSteps={setMaxSteps}
          profile={profile}
          setProfile={setProfile}
          profiles={profiles}
          personas={personas}
          sessions={sessions.length}
          online={Boolean(online)}
          localBase={localBase}
          deepseekReady={deepseekReady}
          version={version}
          extras={extras}
          onExtrasChange={setExtras}
          onClose={() => setSettingsOpen(false)}
          onSave={saveSettingsForm}
        />
      )}

      {toast && (
        <div key={toast.id} className={`toast ${toast.error ? 'err' : ''}`}>
          {toast.text}
        </div>
      )}
    </div>
  );
}
