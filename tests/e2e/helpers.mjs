import { chromium } from 'playwright-core';
import { startServer } from '../../tools/dev-server.mjs';

export const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

export async function launch(extraArgs = []) {
  return chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', ...extraArgs],
  });
}

export { startServer };

export async function openPhone(browser, server, options = {}) {
  const context = await browser.newContext({ ...PHONE, ...options });
  context.setDefaultTimeout(6000);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.url);
  return { context, page, errors };
}

export async function signIn(page, server, name = 'Arta') {
  await page.locator('#setup-name').fill(name);
  await page.locator('#setup-pin').fill(server.pin);
  await page.locator('#setup-go').click();
  await page.locator('#barcode').waitFor({ state: 'visible' });
}

export async function register(page, { barcode, qty, note }) {
  if (barcode !== undefined) {
    await page.locator('#barcode').fill(barcode);
    await page.locator('#barcode').press('Enter');
  }
  if (qty !== undefined) await page.locator('#qty').fill(qty);
  if (note !== undefined) await page.locator('#note').fill(note);
  await page.locator('#next').click();
}

export const activeId = (page) => page.evaluate(() => document.activeElement && document.activeElement.id);

export async function waitFor(check, { timeout = 5000, step = 50 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error('condition not met in time');
    await new Promise((r) => setTimeout(r, step));
  }
}
