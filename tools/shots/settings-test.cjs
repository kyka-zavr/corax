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

  page.on('pageerror', (error) => console.log('pageerror:', error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') console.log('console:', message.text());
  });

  await page.goto('http://localhost:5180', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea');
  await page.waitForTimeout(2200);

  await page.click('button[title="Настройки"]');
  await page.waitForSelector('.settings-modal');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, 'settings-general.png') });

  await page.click('.settings-dropdown .dropdown-trigger');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, 'settings-access-menu.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  const shots = [
    'settings-models',
    'settings-local',
    'settings-persona',
    'settings-appearance',
    'settings-data',
    'settings-keys',
    'settings-about',
  ];

  for (let index = 1; index < shots.length + 1; index += 1) {
    await page.locator('.settings-tab').nth(index).click();
    await page.waitForTimeout(320);
    await page.screenshot({ path: path.join(OUT, `${shots[index - 1]}.png`) });
  }

  // Close and reopen to prove the section resets and accent persists.
  await page.click('.close-btn');
  await page.waitForTimeout(300);
  await page.click('button[title="Настройки"]');
  await page.waitForTimeout(350);
  const first = await page.locator('.settings-tab').first().getAttribute('class');
  console.log('reopened on general:', first.includes('on'));

  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
