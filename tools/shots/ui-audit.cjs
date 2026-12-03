const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });

  for (const [width, height, tag] of [
    [1440, 900, '1440'],
    [1180, 800, '1180'],
    [980, 720, '980'],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 2,
    });
    page.on('pageerror', (error) => console.log('pageerror:', error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') console.log('console:', message.text());
    });

    await page.goto('http://localhost:5180', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('textarea');
    await page.waitForTimeout(2200);

    await page.screenshot({ path: path.join(OUT, `audit-chat-${tag}.png`) });

    await page.click('button[title="Настройки"]');
    await page.waitForSelector('.settings-modal');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `audit-settings-${tag}.png`) });

    if (tag === '1440') {
      await page.locator('.settings-tab').nth(10).click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(OUT, 'audit-appearance.png') });

      const motionToggle = page.locator('.toggle-row').first();
      await motionToggle.click();
      await page.waitForTimeout(250);
      const motion = await page.evaluate(() =>
        document.documentElement.getAttribute('data-motion'),
      );

      await page.locator('.settings-dropdown .dropdown-trigger').last().click();
      await page.waitForTimeout(250);
      await page.locator('.dropdown-menu .dropdown-item').last().click();
      await page.waitForTimeout(350);
      await page.screenshot({ path: path.join(OUT, 'audit-compact.png') });

      const density = await page.evaluate(() => ({
        attr: document.documentElement.getAttribute('data-density'),
        gap: getComputedStyle(document.querySelector('.thread')).rowGap,
      }));

      // restore defaults
      await page.locator('.settings-dropdown .dropdown-trigger').last().click();
      await page.waitForTimeout(200);
      await page.locator('.dropdown-menu .dropdown-item').first().click();
      await motionToggle.click();
      await page.waitForTimeout(250);

      const gear = await page.evaluate(() =>
        Boolean(document.querySelector('.icon-ghost svg')),
      );

      console.log(JSON.stringify({ motion, density, gear }));
    }

    await page.close();
  }

  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
