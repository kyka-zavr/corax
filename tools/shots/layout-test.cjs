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

  page.on('console', (message) => {
    if (message.type() === 'error') console.log('console:', message.text());
  });
  page.on('pageerror', (error) => console.log('pageerror:', error.message));

  await page.goto('http://localhost:5180', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea');
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(OUT, 'splash.png') });

  await page.waitForTimeout(1600);
  await page.screenshot({ path: path.join(OUT, 'layout-expanded.png') });

  await page.click('.access-dropdown .dropdown-trigger');
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, 'dropdown-access.png') });
  await page.keyboard.press('Escape');

  await page.click('.model-dropdown .dropdown-trigger');
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, 'dropdown-model.png') });
  await page.keyboard.press('Escape');

  await page.click('.rail-btn');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, 'layout-collapsed.png') });

  await page.click('.rail-btn');
  await page.waitForTimeout(300);
  await page.click('button[title="Настройки"]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, 'layout-settings.png') });

  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
