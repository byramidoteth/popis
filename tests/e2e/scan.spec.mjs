import test, { before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, startServer, openPhone, signIn, activeId, waitFor } from './helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EAN = '5901234123457'; // on the fake camera; the fixture article "ГЛЕТАРИЦА 130Х480"
let browser; let server; let phone; let clip;

before(async () => {
  clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'popis-cam-')), 'barcode.y4m');
  execFileSync('python3', [path.join(HERE, 'make_barcode_video.py'), EAN, clip]);
  browser = await launch([
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-video-capture=${clip}`,
  ]);
});
after(async () => { await browser.close(); fs.rmSync(path.dirname(clip), { recursive: true, force: true }); });
beforeEach(async () => { server = await startServer(); });
afterEach(async () => {
  assert.deepEqual(phone.errors, [], 'page threw errors');
  await phone.context.close();
  await server.close();
});

async function open(initScript) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  context.setDefaultTimeout(15000);
  if (initScript) await context.addInitScript(initScript);
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(server.url);
  phone = { context, page, errors, requests };
  await signIn(page, server);
  return phone;
}

test('scanning with the camera fills the barcode and the article, and moves to quantity', async () => {
  const { page } = await open();
  await page.locator('#scan').click();
  await page.locator('#scanner').waitFor({ state: 'visible' });
  await waitFor(async () => (await page.locator('#barcode').inputValue()) === EAN, { timeout: 15000 });
  assert.equal(await page.locator('#name').inputValue(), 'ГЛЕТАРИЦА 130Х480');
  assert.equal(await page.locator('#scanner').isVisible(), false);
  assert.equal(await activeId(page), 'qty');
});

test('the barcode reader is loaded from the page itself, not from another site', async () => {
  const { page, requests } = await open();
  await page.locator('#scan').click();
  await waitFor(async () => (await page.locator('#barcode').inputValue()) === EAN, { timeout: 15000 });
  const origin = new URL(server.url).origin;
  assert.ok(requests.includes(origin + '/vendor/zxing_reader.wasm'), 'wasm must come from ./vendor/');
  assert.deepEqual(requests.filter((u) => !u.startsWith(origin)), []);
});

test('the browser\'s own barcode reader is used when it can read EAN-13', async () => {
  const { page, requests } = await open(() => {
    window.BarcodeDetector = class {
      static async getSupportedFormats() { return ['ean_13', 'qr_code']; }
      constructor(options) { window.__nativeFormats = options.formats; }
      async detect() { return [{ rawValue: '6928073673348', format: 'ean_13' }]; }
    };
  });
  await page.locator('#scan').click();
  await waitFor(async () => (await page.locator('#barcode').inputValue()) === '6928073673348', { timeout: 15000 });
  assert.deepEqual(await page.evaluate(() => window.__nativeFormats), ['ean_13', 'qr_code']);
  assert.equal(requests.some((u) => u.endsWith('.wasm')), false);
});

test('a browser reader that cannot read EAN-13 is not used', async () => {
  const { page } = await open(() => {
    window.BarcodeDetector = class {
      static async getSupportedFormats() { return ['qr_code']; }
      async detect() { return [{ rawValue: 'WRONG', format: 'qr_code' }]; }
    };
  });
  await page.locator('#scan').click();
  await waitFor(async () => (await page.locator('#barcode').inputValue()) === EAN, { timeout: 15000 });
});

test('closing the scanner turns the camera off', async () => {
  const { page } = await open(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.__tracks = [];
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await original(constraints);
      window.__tracks.push(...stream.getTracks());
      return stream;
    };
    // a reader that never finds anything, so the scanner stays open
    window.BarcodeDetector = class {
      static async getSupportedFormats() { return ['ean_13']; }
      async detect() { return []; }
    };
  });
  await page.locator('#scan').click();
  await waitFor(() => page.evaluate(() => window.__tracks.length > 0 && window.__tracks.every((t) => t.readyState === 'live')));
  await page.locator('#scan-close').click();
  assert.equal(await page.locator('#scanner').isVisible(), false);
  assert.deepEqual(await page.evaluate(() => window.__tracks.map((t) => t.readyState)), ['ended']);
  assert.equal(await page.locator('#barcode').inputValue(), '');
});

test('after a scanned record is saved the next scan is one tap away', async () => {
  const { page } = await open();
  await page.locator('#scan').click();
  await waitFor(async () => (await page.locator('#barcode').inputValue()) === EAN, { timeout: 15000 });
  await page.locator('#qty').fill('3');
  await page.locator('#next').click();
  await page.locator('#toast').waitFor({ state: 'visible' });
  assert.equal(await activeId(page), 'scan');
  await waitFor(() => server.sheetRows().length === 1);
  assert.deepEqual(server.sheetRows()[0].slice(1, 4), [EAN, 'ГЛЕТАРИЦА 130Х480', 3]);
});

test('when the camera is refused there is a message and typing still works', async () => {
  const { page } = await open(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('denied', 'NotAllowedError'); };
  });
  await page.locator('#scan').click();
  await page.locator('#error').waitFor({ state: 'visible' });
  assert.match(await page.locator('#error').innerText(), /Kamera nuk u lejua/);
  assert.equal(await page.locator('#scanner').isVisible(), false);
  await page.locator('#barcode').fill('6928073673348');
  await page.locator('#barcode').press('Enter');
  assert.equal(await page.locator('#name').inputValue(), 'БОНСЕК ИНГЦО 300ММ ХХФ3008');
});
