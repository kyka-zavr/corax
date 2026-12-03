const { chromium } = require('playwright-core');
const path = require('path');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (error) => console.log('ERR', error.message));

  await page.goto('http://localhost:5180', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea');
  await page.waitForTimeout(2300);

  const before = await page.locator('.model').count();
  await page.click('.new');
  await page.waitForTimeout(900);
  const after = await page.locator('.model').count();
  const empty = await page.locator('.empty').count();

  await page.screenshot({
    path: path.join(__dirname, 'out', 'new-empty-rail.png'),
  });

  console.log(JSON.stringify({ before, after, empty }));
  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
