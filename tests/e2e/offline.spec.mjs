import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, startServer, openPhone, signIn, register, waitFor } from './helpers.mjs';

let browser; let server;
before(async () => { browser = await launch(); server = await startServer(); });
after(async () => { await browser.close(); await server.close(); });

test('after one visit the page opens with no internet, finds articles, and sends when the internet is back', async () => {
  const { context, page, errors } = await openPhone(browser, server);
  await signIn(page, server);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await waitFor(() => page.evaluate(() => !!navigator.serviceWorker.controller || navigator.serviceWorker.ready.then(() => false)));
  await page.reload(); // now controlled by the service worker, shell cached
  await page.locator('#barcode').waitFor({ state: 'visible' });

  await context.setOffline(true);
  await page.reload();
  await page.locator('#barcode').waitFor({ state: 'visible' });
  const fontOk = await page.evaluate(() => document.fonts.ready.then(() => document.fonts.check('16px Geologica')));
  assert.equal(fontOk, true, 'the font must come from the cache');

  await register(page, { barcode: '6928073673348', qty: '5' });
  assert.equal(await page.locator('#toast').isVisible(), true);
  await page.locator('#pending').waitFor({ state: 'visible' });
  assert.match(await page.locator('#net').innerText(), /Pa internet/);
  assert.equal(server.sheetRows().length, 0);

  await context.setOffline(false);
  await waitFor(() => server.sheetRows().length === 1, { timeout: 10000 });
  await page.locator('#pending').waitFor({ state: 'hidden' });
  assert.equal(server.sheetRows()[0][3], 5);
  assert.deepEqual(errors, []);
  await context.close();
});

test('requests to the script are never answered from the cache', async () => {
  const { context, page } = await openPhone(browser, server);
  await signIn(page, server);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.locator('#barcode').waitFor({ state: 'visible' });
  const cached = await page.evaluate(async () => {
    const urls = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) urls.push(new URL(request.url).pathname);
    }
    return urls;
  });
  assert.ok(cached.includes('/app.js'), 'the shell is cached');
  assert.ok(cached.includes('/vendor/zxing_reader.wasm'), 'the barcode reader is cached for offline scanning');
  assert.equal(cached.some((p) => p.startsWith('/api')), false);
  await context.close();
});
