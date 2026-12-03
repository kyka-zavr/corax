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

  await page.goto('http://localhost:5180', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea');
  await page.waitForTimeout(2200);

  await page.click('button[title="Настройки"]');
  await page.waitForSelector('.settings-modal');
  await page.locator('.settings-tab').nth(4).click();
  await page.waitForTimeout(400);

  await page.locator('.accent-swatch').nth(1).click();
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(OUT, 'settings-accent-ice.png') });

  const applied = await page.evaluate(() => ({
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    stored: localStorage.getItem('corax.accent'),
  }));

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea');
  await page.waitForTimeout(2200);

  const persisted = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
  );

  await page.click('.model-dropdown .dropdown-trigger');
  await page.waitForTimeout(320);
  await page.screenshot({ path: path.join(OUT, 'composer-model-menu.png') });

  console.log(JSON.stringify({ applied, persisted }));

  await page.keyboard.press('Escape');

  // Reset the accent for the next capture run.
  await page.evaluate(() => localStorage.removeItem('corax.accent'));

  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
