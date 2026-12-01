const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const dir = path.join(process.env.TEMP, 'corax-ui-agent');
fs.mkdirSync(dir, { recursive: true });

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });

  page.on('console', (message) => {
    if (message.type() === 'error') console.log('console:', message.text());
  });

  await page.goto('http://localhost:5180', { waitUntil: 'networkidle' });
  await page.waitForSelector('textarea');
  await page.getByRole('button', { name: 'Агент' }).click();

  await page.fill('.agent-field input', 'C:\\C-Projects\\Corax');
  await page.fill(
    'textarea',
    'Найди, где в проекте создаётся axum Router. Ответь файлом и строкой.',
  );
  await page.keyboard.press('Enter');

  await page.waitForSelector('.tool-card', { timeout: 90000 });
  await page.waitForSelector('.msg[data-role="assistant"]', { timeout: 180000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(OUT, 'agent-read.png') });
  console.log('READ TOOLS:', await page.locator('.tool-card').count());

  await page.locator('button.new').click();
  await page.waitForTimeout(600);

  await page.fill('.agent-field input', dir);
  await page.check('.agent-check input');
  await page.fill('textarea', 'Создай файл ui-approve.txt с текстом hello.');
  await page.keyboard.press('Enter');

  await page.waitForSelector('.approval-card', { timeout: 180000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, 'agent-approval.png') });
  console.log('APPROVAL CARD: yes');

  await page.locator('.approval-card .btn.primary').click();
  await page.waitForSelector('.approval-result.allowed', { timeout: 30000 }).catch(() => {});
  await page.waitForSelector('.msg[data-role="assistant"]', { timeout: 180000 });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(OUT, 'agent-write.png') });

  const file = path.join(dir, 'ui-approve.txt');
  console.log('FILE:', fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : 'missing');

  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
