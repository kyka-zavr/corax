const BASE = (import.meta.env.VITE_CORAX_BASE as string | undefined) ?? 'http://127.0.0.1:8787';

export type Profile = {
  id: string;
  description?: string;
  context_length?: number;
  owned_by?: string;
  provider?: string;
  upstream?: string;
  temperature?: number;
};

export type HealthInfo = {
  ok: boolean;
  version?: string;
  local_base?: string;
};

export type PersonaCard = {
  id: string;
  name: string;
  description?: string;
  tags?: string[];
  modes?: string[];
};

export type PersonaMode = {
  id: string;
  label: string;
  persona?: string;
  model_profile?: string;
};

export type PersonasResponse = {
  cards: PersonaCard[];
  modes: PersonaMode[];
};

export type AgentSettings = {
  cwd: string;
  allow_writes: boolean;
  auto_approve: boolean;
  full_access: boolean;
  max_steps: number;
};

export type ModelSettings = {
  default_profile: string;
};

export type Settings = {
  agent: AgentSettings;
  models: ModelSettings;
};

export async function getSettings(): Promise<Settings> {
  const response = await fetch(`${BASE}/settings`);
  if (!response.ok) throw new Error(`settings: ${response.status}`);
  return (await response.json()) as Settings;
}

export async function saveSettings(settings: Settings): Promise<boolean> {
  const response = await fetch(`${BASE}/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
  return response.ok;
}

export type Session = {
  id: string;
  title: string;
  mode?: string;
  persona?: string;
  created_at: number;
  updated_at: number;
};

export type StoredMessage = {
  id: string;
  session_id: string;
  role: string;
  origin?: string;
  content: string;
  created_at: number;
};

export async function listSessions(): Promise<Session[]> {
  const response = await fetch(`${BASE}/sessions`);
  if (!response.ok) throw new Error(`sessions: ${response.status}`);
  const data = await response.json();
  return (data.sessions ?? []) as Session[];
}

export async function createSession(title: string): Promise<Session> {
  const response = await fetch(`${BASE}/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  if (!response.ok) throw new Error(`create session: ${response.status}`);
  const data = await response.json();
  return {
    id: data.id,
    title: data.title ?? title,
    created_at: 0,
    updated_at: 0,
  };
}

export async function getSessionMessages(id: string): Promise<StoredMessage[]> {
  const response = await fetch(`${BASE}/sessions/${encodeURIComponent(id)}/messages`);
  if (!response.ok) throw new Error(`messages: ${response.status}`);
  const data = await response.json();
  return (data.messages ?? []) as StoredMessage[];
}

export type AgentEvent =
  | { type: 'tool_call'; tool: string; args: unknown }
  | { type: 'tool_result'; tool: string; ok: boolean; result: string }
  | { type: 'approval_required'; id: string; tool: string; args: unknown }
  | { type: 'answer'; text: string; steps?: unknown[] }
  | { type: 'error'; message: string };

export async function runAgent(
  params: {
    task: string;
    sessionId?: string;
    cwd?: string;
    model?: string;
    allowWrites: boolean;
    autoApprove?: boolean;
    fullAccess?: boolean;
    maxSteps?: number;
    signal: AbortSignal;
  },
  onEvent: (event: AgentEvent) => void,
): Promise<void> {
  const response = await fetch(`${BASE}/agent/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      task: params.task,
      session_id: params.sessionId,
      cwd: params.cwd,
      model: params.model,
      allow_writes: params.allowWrites,
      auto_approve: params.autoApprove,
      full_access: params.fullAccess,
      max_steps: params.maxSteps,
    }),
    signal: params.signal,
  });

  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => '');
    throw new Error(`agent ${response.status}: ${text.slice(0, 300)}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary = buffer.indexOf('\n\n');
    while (boundary >= 0) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);

      for (const line of block.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload) continue;
        if (payload === '[DONE]') return;
        try {
          onEvent(JSON.parse(payload) as AgentEvent);
        } catch {
          // ignore malformed event
        }
      }

      boundary = buffer.indexOf('\n\n');
    }
  }
}

export async function approveAgent(id: string, allow: boolean): Promise<boolean> {
  const response = await fetch(`${BASE}/agent/approve/${encodeURIComponent(id)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ allow }),
  });
  if (!response.ok) return false;
  const data = await response.json();
  return Boolean(data.ok);
}

export async function cancelAgent(): Promise<boolean> {
  const response = await fetch(`${BASE}/agent/cancel`, { method: 'POST' });
  return response.ok;
}

export async function getPersonas(): Promise<PersonasResponse> {
  const response = await fetch(`${BASE}/admin/personas`);
  if (!response.ok) throw new Error(`personas: ${response.status}`);
  return (await response.json()) as PersonasResponse;
}

export type ChatMessage = {
  role: 'user' | 'assistant' | 'system';
  content: string;
};

type Handlers = {
  onToken: (text: string) => void;
  onReasoning: (text: string) => void;
  onDone: () => void;
  onError: (message: string) => void;
};

export async function getModels(): Promise<Profile[]> {
  const response = await fetch(`${BASE}/v1/models`);
  if (!response.ok) throw new Error(`models: ${response.status}`);
  const data = await response.json();
  return (data.data ?? []) as Profile[];
}

export async function getHealth(): Promise<HealthInfo> {
  const response = await fetch(`${BASE}/health`);
  if (!response.ok) throw new Error(`health: ${response.status}`);
  return (await response.json()) as HealthInfo;
}

export async function checkHealth(): Promise<boolean> {
  try {
    return (await getHealth()).ok;
  } catch {
    return false;
  }
}

export async function streamChat(
  params: { model: string; sessionId?: string; messages: ChatMessage[]; signal: AbortSignal },
  handlers: Handlers,
): Promise<void> {
  const response = await fetch(`${BASE}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: params.model,
      session_id: params.sessionId,
      messages: params.messages,
      stream: true,
      max_tokens: 4096,
    }),
    signal: params.signal,
  });

  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => '');
    handlers.onError(`gateway ${response.status}: ${text.slice(0, 300)}`);
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary = buffer.indexOf('\n\n');
    while (boundary >= 0) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);

      for (const line of block.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload) continue;
        if (payload === '[DONE]') {
          handlers.onDone();
          return;
        }
        try {
          const json = JSON.parse(payload);
          const delta = json.choices?.[0]?.delta;
          if (delta?.reasoning_content) handlers.onReasoning(delta.reasoning_content);
          if (delta?.content) handlers.onToken(delta.content);
        } catch {
          // ignore keep-alive and malformed chunks
        }
      }

      boundary = buffer.indexOf('\n\n');
    }
  }

  handlers.onDone();
}
