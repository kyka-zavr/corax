const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });

const SHOTS = [
  'settings-general',
  'settings-providers',
  'settings-models',
  'settings-local',
  'settings-persona',
  'settings-voice',
  'settings-avatar',
  'settings-proactivity',
  'settings-extensions',
  'settings-memory',
  'settings-appearance',
  'settings-data',
  'settings-keys',
  'settings-updates',
  'settings-about',
];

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
  await page.waitForTimeout(450);
  const tabCount = await page.evaluate(
    () => document.querySelectorAll('.settings-tab').length,
  );

  for (let index = 0; index < SHOTS.length; index += 1) {
    if (index > 0) {
      await page.locator('.settings-tab').nth(index).click();
      await page.waitForTimeout(280);
    }
    await page.screenshot({ path: path.join(OUT, `${SHOTS[index]}.png`) });
  }

  // Persist a non-default voice flag through the real settings endpoint.
  await page.locator('.settings-tab').nth(5).click();
  await page.waitForTimeout(250);
  await page.locator('.toggle-row').first().click();
  await page.click('.modal-actions .btn.primary');
  await page.waitForTimeout(700);

  const saved = await page.evaluate(async () => {
    const response = await fetch('http://127.0.0.1:8787/settings');
    return response.json();
  });

  await page.click('button[title="Настройки"]');
  await page.waitForTimeout(350);
  await page.locator('.settings-tab').nth(5).click();
  await page.waitForTimeout(250);
  const reopened = await page
    .locator('.toggle-row')
    .first()
    .getAttribute('aria-checked');

  // Restore the default.
  await page.locator('.toggle-row').first().click();
  await page.click('.modal-actions .btn.primary');
  await page.waitForTimeout(600);

  console.log(
    JSON.stringify({
      savedVoiceEnabled: saved.voice?.enabled,
      savedAvatarMode: saved.avatar?.mode,
      savedLevel: saved.proactivity?.level,
      savedRetention: saved.memory?.retention_days,
      reopenedChecked: reopened,
      tabCount,
    }),
  );

  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
