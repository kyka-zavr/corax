const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log('console:', msg.text());
  });
  page.on('pageerror', (err) => console.log('pageerror:', err.message));

  await page.goto('http://localhost:5180', { waitUntil: 'networkidle' });
  await page.waitForSelector('textarea', { timeout: 30000 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(OUT, '01-empty.png') });

  await page.fill('textarea', 'Привет. Представься как Ленора — одним предложением.');
  await page.keyboard.press('Enter');

  await page.waitForSelector('.msg[data-role="assistant"]', { timeout: 30000 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT, '02-streaming.png') });

  await page
    .waitForFunction(() => !document.querySelector('.btn.danger'), null, { timeout: 120000 })
    .catch(() => console.log('stream did not finish in time'));
  await page.waitForTimeout(1200);

  // Second, long answer: exercise the autoscroll fix.
  await page.fill(
    'textarea',
    'Расскажи о себе подробно: кто ты, что умеешь, чего не можешь. Добавь список из пяти пунктов.',
  );
  await page.keyboard.press('Enter');
  await page
    .waitForFunction(() => !document.querySelector('.btn.danger'), null, { timeout: 120000 })
    .catch(() => console.log('second stream did not finish in time'));
  await page.waitForTimeout(1500);

  const distance = await page.evaluate(() => {
    const el = document.querySelector('.messages');
    return el ? el.scrollHeight - el.scrollTop - el.clientHeight : -1;
  });
  console.log('SCROLL DISTANCE:', distance);

  const metrics = await page.evaluate(() => {
    const el = document.querySelector('.messages');
    if (!el) return null;
    return {
      client: el.clientHeight,
      scroll: el.scrollHeight,
      top: el.scrollTop,
      overflow: getComputedStyle(el).overflowY,
    };
  });
  console.log('METRICS:', JSON.stringify(metrics));

  if (metrics) {
    await page.evaluate(() => {
      const el = document.querySelector('.messages');
      if (el) el.scrollTop = 120;
    });
    const afterUp = await page.evaluate(() => {
      const el = document.querySelector('.messages');
      return el ? el.scrollHeight - el.scrollTop - el.clientHeight : -1;
    });
    console.log('DISTANCE AFTER UP:', afterUp);

    await page.evaluate(() => {
      const el = document.querySelector('.messages');
      if (el) el.scrollTop = el.scrollHeight;
    });
    await page.waitForTimeout(300);
  }

  const text = await page.locator('.msg[data-role="assistant"] .msg-body').last().innerText();
  await page.screenshot({ path: path.join(OUT, '03-answer.png') });

  // Reload: history must come back from SQLite, not from memory.
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.msg', { timeout: 30000 });
  await page.waitForTimeout(1200);
  const restored = await page.locator('.msg').count();
  console.log('MESSAGES AFTER RELOAD:', restored);
  await page.screenshot({ path: path.join(OUT, '04-restored.png') });

  console.log('ANSWER:', text.replace(/\s+/g, ' ').slice(0, 240));
  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
