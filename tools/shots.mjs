// Screenshots of the main states with the real article list, for a visual check.
import fs from 'node:fs';
import path from 'node:path';
import { launch, signIn, register, waitFor } from '../tests/e2e/helpers.mjs';
import { startServer } from './dev-server.mjs';

const out = process.argv[2] || 'private/shots';
fs.mkdirSync(out, { recursive: true });
const seedPath = 'private/seed.json';
const articles = fs.existsSync(seedPath)
  ? JSON.parse(fs.readFileSync(seedPath, 'utf8')).map(([code, name, unit, barcodes]) => ({ code, name, unit, barcodes }))
  : undefined;
const server = await startServer({ articles });
const browser = await launch();
for (const [label, viewport] of [['390', { width: 390, height: 844 }], ['360', { width: 360, height: 740 }]]) {
  const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const shot = (name) => page.screenshot({ path: path.join(out, `${label}-${name}.png`) });
  await page.goto(server.url);
  await page.locator('#setup-name').fill('Arta');
  await shot('1-setup');
  await signIn(page, server, 'Arta');
  await shot('2-empty');
  await page.locator('#barcode').fill('6928073673348');
  await page.locator('#barcode').press('Enter');
  await page.locator('#qty').fill('12');
  await page.locator('#note').fill('rafti 3, lart');
  await shot('3-matched');
  await page.locator('#next').click();
  await page.locator('#toast').waitFor({ state: 'visible' });
  await shot('4-saved');
  await page.locator('#name').fill('gletarica 130');
  await page.locator('#suggestions button').first().waitFor({ state: 'visible' });
  await shot('5-search');
  await page.locator('#clear').click();
  await page.locator('#barcode').fill('4444444444444');
  await page.locator('#barcode').press('Enter');
  await page.locator('#name').fill('Kova plastike 10L');
  await page.locator('#qty').fill('2,5');
  await shot('6-new');
  await page.locator('#next').click();
  await register(page, { barcode: '5310040000140', qty: '7' });
  await waitFor(() => server.sheetRows().length >= 3);
  await page.locator('#tab-list').click();
  await page.locator('#list li:not(.empty)').first().waitFor({ state: 'visible' });
  await page.locator('#tab-register').click();
  server.state.apiUp = false;
  await register(page, { barcode: '6925582106152', qty: '1' });
  await page.locator('#pending').waitFor({ state: 'visible' });
  await page.locator('#tab-list').click();
  await page.waitForTimeout(2600);
  await shot('7-list');
  server.state.apiUp = true;
  await context.close();
}
await browser.close();
await server.close();
console.log('screenshots in', out);
