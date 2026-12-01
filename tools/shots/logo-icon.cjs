const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const svgPath = path.join(__dirname, '../../ui/public/logo-mark.svg');
const svg = fs.readFileSync(svgPath, 'utf8');

const targets = [
  { size: 1024, out: path.join(__dirname, '../../ui/app-icon.png') },
  { size: 128, out: path.join(__dirname, '../../ui/public/favicon.png') },
];

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });

  for (const { size, out } of targets) {
    const width = Math.round(size * 0.52);
    const height = Math.round(size * 0.65);
    const mark = svg.replace('width="194" height="243"', `width="${width}" height="${height}"`);

    const page = await browser.newPage({
      viewport: { width: size, height: size },
      deviceScaleFactor: 1,
    });

    await page.setContent(
      `<!doctype html><html><body style="margin:0;width:${size}px;height:${size}px;background:#08080C;display:flex;align-items:center;justify-content:center">${mark}</body></html>`,
      { waitUntil: 'load' },
    );
    await page.waitForTimeout(150);
    await page.screenshot({ path: out });
    await page.close();
    console.log('wrote', out);
  }

  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
