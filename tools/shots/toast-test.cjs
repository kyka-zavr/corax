const { chromium } = require('playwright-core');
const path = require('path');

const OUT = path.join(__dirname, 'out');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });
  page.on('pageerror', (error) => console.log('pageerror:', error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') console.log('console:', message.text());
  });

  await page.goto('http://localhost:5180', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea');
  await page.waitForTimeout(2200);

  await page.click('.new');
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(OUT, 'final-empty.png') });

  await page.click('button[title="Настройки"]');
  await page.waitForSelector('.settings-modal');
  await page.waitForTimeout(350);
  await page.click('.modal-actions .btn.primary');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, 'final-toast.png') });

  const toast = await page
    .locator('.toast')
    .textContent()
    .catch(() => null);
  console.log(JSON.stringify({ toast }));

  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
