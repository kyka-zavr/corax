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
  await page.screenshot({ path: path.join(OUT, 'final-chat.png') });

  // New empty conversation.
  await page.click('.new');
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(OUT, 'final-empty.png') });

  // Collapsed rail on a non-empty chat.
  await page.locator('.model').first().click();
  await page.waitForTimeout(700);
  await page.click('.rail-btn');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, 'final-collapsed.png') });
  await page.click('.rail-btn');
  await page.waitForTimeout(450);

  // Short window: every settings tab should fit the nav.
  await page.setViewportSize({ width: 980, height: 720 });
  await page.waitForTimeout(400);
  await page.click('button[title="Настройки"]');
  await page.waitForSelector('.settings-modal');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, 'final-settings-980.png') });

  const nav = await page.evaluate(() => {
    const navEl = document.querySelector('.settings-nav');
    const last = document.querySelectorAll('.settings-tab')[14];
    return {
      overflowing: navEl.scrollHeight > navEl.clientHeight,
      lastBottom: last.getBoundingClientRect().bottom,
      navBottom: navEl.getBoundingClientRect().bottom,
    };
  });

  console.log(JSON.stringify({ nav }));
  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
