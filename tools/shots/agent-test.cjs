const BASE = 'http://127.0.0.1:8788';

async function createSession(title) {
  const response = await fetch(`${BASE}/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  if (!response.ok) throw new Error(`create session: ${response.status}`);
  return response.json();
}

async function runAgent(task, allowWrites, cwd, sessionId) {
  const response = await fetch(`${BASE}/agent/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      task,
      session_id: sessionId,
      allow_writes: allowWrites,
      cwd,
    }),
  });

  if (!response.ok) {
    throw new Error(`agent run: ${response.status} ${await response.text()}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const events = [];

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
        if (payload === '[DONE]') return events;

        const event = JSON.parse(payload);
        events.push(event);
        console.log(`EVENT ${event.type}`, JSON.stringify(event).slice(0, 220));

        if (event.type === 'approval_required') {
          const approval = await fetch(`${BASE}/agent/approve/${event.id}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ allow: true }),
          });
          console.log('APPROVED', approval.status, await approval.text());
        }
      }

      boundary = buffer.indexOf('\n\n');
    }
  }

  return events;
}

(async () => {
  const session = await createSession('HTTP agent test');
  console.log('SESSION', session.id);

  const readOnly = await runAgent(
    'Найди, где в проекте создаётся axum Router. Ответь файлом и строкой.',
    false,
    'C:\\C-Projects\\Corax',
    session.id,
  );
  const readAnswer = readOnly.find((event) => event.type === 'answer');
  console.log('READ-ONLY ANSWER:', readAnswer?.text?.slice(0, 160));
  console.log('READ-ONLY STEPS:', readOnly.filter((event) => event.type === 'tool_call').length);

  const fs = require('fs');
  const path = require('path');
  const dir = path.join(process.env.TEMP, 'corax-http-approve');
  fs.mkdirSync(dir, { recursive: true });

  const writeRun = await runAgent(
    'Создай файл approve.txt с текстом hello.',
    true,
    dir,
    session.id,
  );
  const writeAnswer = writeRun.find((event) => event.type === 'answer');
  const approvals = writeRun.filter((event) => event.type === 'approval_required').length;
  console.log('WRITE ANSWER:', writeAnswer?.text?.slice(0, 160));
  console.log('APPROVALS:', approvals);
  console.log('FILE:', fs.existsSync(path.join(dir, 'approve.txt'))
    ? fs.readFileSync(path.join(dir, 'approve.txt'), 'utf8')
    : 'missing');

  const history = await fetch(`${BASE}/sessions/${session.id}/messages`).then((r) => r.json());
  console.log('HISTORY:', history.messages?.map((m) => m.role).join(','));
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
