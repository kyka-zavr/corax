const { chromium } = require('playwright-core');
const path = require('path');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({
    viewport: { width: 900, height: 600 },
    deviceScaleFactor: 2,
  });
  page.on('pageerror', (error) => console.log('ERR', error.message));

  await page.goto('http://localhost:5180', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea');
  await page.waitForTimeout(2200);
  await page.screenshot({ path: path.join(__dirname, 'out', 'min-chat.png') });

  await page.click('button[title="Настройки"]');
  await page.waitForSelector('.settings-modal');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(__dirname, 'out', 'min-settings.png') });

  const nav = await page.evaluate(() => {
    const n = document.querySelector('.settings-nav');
    const last = document.querySelectorAll('.settings-tab')[14];
    return {
      overflow: n.scrollHeight > n.clientHeight,
      lastBottom: Math.round(last.getBoundingClientRect().bottom),
      navBottom: Math.round(n.getBoundingClientRect().bottom),
    };
  });
  console.log(JSON.stringify(nav));
  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
