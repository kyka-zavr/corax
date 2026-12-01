const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });

const IMAGE = process.env.CUTTER_IMAGE ??
  'C:\\C-Projects\\Lenore\\references\\first\\Gemini_Generated_Image_sto649sto649sto6.jpg';

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({
    viewport: { width: 1400, height: 900 },
    deviceScaleFactor: 1,
  });

  page.on('console', (message) => {
    if (message.type() === 'error') console.log('console:', message.text());
  });
  page.on('pageerror', (error) => console.log('pageerror:', error.message));

  await page.goto('file:///C:/C-Projects/Corax/tools/spritesheet-cutter/index.html');
  await page.setInputFiles('#file', IMAGE);
  await page.waitForFunction(() => document.querySelector('#view').width === 1024, null, {
    timeout: 30000,
  });

  await page.evaluate(() => {
    window.coraxCutter.addBox('head', 40, 20, 220, 240);
    window.coraxCutter.addBox('hair_front', 20, 250, 260, 260);
    window.coraxCutter.addBox('eye_l', 40, 510, 100, 90);
  });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#export'),
  ]);

  const zipPath = path.join(OUT, 'parts.zip');
  await download.saveAs(zipPath);
  console.log('ZIP', zipPath, fs.statSync(zipPath).size, 'bytes');

  await page.screenshot({ path: path.join(OUT, 'cutter.png') });
  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
