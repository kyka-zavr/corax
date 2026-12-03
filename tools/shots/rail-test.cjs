const { chromium } = require('playwright-core');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  await page.goto('http://localhost:5180', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea');
  await page.waitForTimeout(1800);

  const width = () =>
    page.evaluate(() => document.querySelector('.rail').getBoundingClientRect().width);

  const before = await width();
  await page.click('.rail-btn');
  await page.waitForTimeout(80);
  const mid = await width();
  await page.waitForTimeout(450);
  const after = await width();

  console.log(JSON.stringify({ before, mid, after, animated: mid < before && mid > after }));
  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
