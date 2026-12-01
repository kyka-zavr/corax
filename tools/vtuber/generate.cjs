// Generate one slot from prompts.json through ComfyUI's /prompt API.
// ComfyUI must be running (default http://127.0.0.1:8188).
//
//   node generate.cjs --slot base
//   node generate.cjs --slot happy --seed 123
//   node generate.cjs --slot base --prompt "custom prompt" --width 832 --height 1216

const fs = require('fs');
const path = require('path');

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

async function main() {
  const host = arg('host', 'http://127.0.0.1:8188');
  const slotName = arg('slot', 'base');

  const config = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'prompts.json'), 'utf8'),
  );
  const slot = config.slots[slotName];
  if (!slot) {
    throw new Error(`unknown slot: ${slotName} (have: ${Object.keys(config.slots).join(', ')})`);
  }

  const positive = arg('prompt', slot.prompt).replaceAll('{character}', config.character);
  const negative = arg('negative', slot.negative ?? config.negative);
  const seed = Number(arg('seed', slot.seed ?? 42));
  const width = Number(arg('width', slot.width ?? 1024));
  const height = Number(arg('height', slot.height ?? 1024));
  const prefix = arg('prefix', slot.prefix ?? `lenore/${slotName}`);

  const workflow = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'comfy', 'base.json'), 'utf8'),
  );
  workflow['2'].inputs.text = positive;
  workflow['3'].inputs.text = negative;
  workflow['4'].inputs.width = width;
  workflow['4'].inputs.height = height;
  workflow['5'].inputs.seed = seed;
  workflow['7'].inputs.filename_prefix = prefix;

  const response = await fetch(`${host}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: workflow,
      client_id: `corax-${Date.now()}`,
    }),
  });

  if (!response.ok) {
    throw new Error(`comfy ${response.status}: ${await response.text()}`);
  }

  const queued = await response.json();
  console.log('queued', queued.prompt_id);

  for (let attempt = 0; attempt < 300; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const history = await fetch(`${host}/history/${queued.prompt_id}`).then((r) => r.json());
    const entry = history[queued.prompt_id];
    if (!entry) continue;

    const images = Object.values(entry.outputs ?? {}).flatMap((output) => output.images ?? []);
    if (images.length) {
      for (const image of images) {
        console.log(path.join('output', image.subfolder ?? '', image.filename));
      }
      return;
    }

    if (entry.status?.status_str === 'error') {
      throw new Error(JSON.stringify(entry.status));
    }
  }

  throw new Error('timeout: ComfyUI did not finish in 5 minutes');
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
