import test, { before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { launch, startServer, openPhone, signIn, register, activeId, waitFor } from './helpers.mjs';

let browser; let server; let phone;
before(async () => { browser = await launch(); });
after(async () => { await browser.close(); });
beforeEach(async () => { server = await startServer(); phone = await openPhone(browser, server); });
afterEach(async () => {
  assert.deepEqual(phone.errors, [], 'page threw errors');
  await phone.context.close();
  await server.close();
});

test('first visit asks for a name and the access code, and refuses a wrong code', async () => {
  const { page } = phone;
  await page.locator('#setup-name').fill('Arta');
  await page.locator('#setup-pin').fill('111111');
  await page.locator('#setup-go').click();
  await page.locator('#setup-error').waitFor({ state: 'visible' });
  assert.match(await page.locator('#setup-error').innerText(), /Kodi i hyrjes nuk është i saktë/);
  assert.equal(await page.locator('#barcode').isVisible(), false);
  await page.locator('#setup-pin').fill(server.pin);
  await page.locator('#setup-go').click();
  await page.locator('#barcode').waitFor({ state: 'visible' });
  assert.match(await page.locator('#who').innerText(), /Arta/);
});

test('name and code are remembered on the next visit', async () => {
  const { page } = phone;
  await signIn(page, server);
  await page.reload();
  await page.locator('#barcode').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#setup-name').isVisible(), false);
});

test('typing a known barcode fills the name and unit and moves to quantity', async () => {
  const { page } = phone;
  await signIn(page, server);
  await page.locator('#barcode').fill('6928073673348');
  await page.locator('#barcode').press('Enter');
  assert.equal(await page.locator('#name').inputValue(), 'БОНСЕК ИНГЦО 300ММ ХХФ3008');
  assert.equal(await page.locator('#unit').innerText(), 'Kom');
  assert.equal(await activeId(page), 'qty');
});

test('Next saves, confirms, empties the form and returns to the barcode field', async () => {
  const { page } = phone;
  await signIn(page, server, 'Arta');
  await register(page, { barcode: '6928073673348', qty: '4', note: 'rafti 2' });
  await page.locator('#toast').waitFor({ state: 'visible' });
  assert.equal((await page.locator('#toast').innerText()).trim(), 'U ruajt me sukses');
  for (const id of ['barcode', 'name', 'qty', 'note']) assert.equal(await page.locator('#' + id).inputValue(), '', id);
  assert.equal(await activeId(page), 'barcode');
  await waitFor(() => server.sheetRows().length === 1);
  const row = server.sheetRows()[0];
  assert.deepEqual(row.slice(0, 9), [1, '6928073673348', 'БОНСЕК ИНГЦО 300ММ ХХФ3008', 4, 'rafti 2', '10139026', 'Kom', '', 'Arta']);
});

test('the saved record is in the list tab', async () => {
  const { page } = phone;
  await signIn(page, server);
  await register(page, { barcode: '6928073673348', qty: '4' });
  await waitFor(() => server.sheetRows().length === 1);
  await page.locator('#tab-list').click();
  const item = page.locator('#list li:not(.empty)').first();
  await item.waitFor({ state: 'visible' });
  const text = await item.innerText();
  assert.match(text, /БОНСЕК ИНГЦО 300ММ ХХФ3008/);
  assert.match(text, /6928073673348/);
  assert.match(text, /4\s*Kom/);
  assert.match(text, /Arta/);
  assert.equal(await page.locator('#list-count').innerText(), '1 regjistrim gjithsej');
});

test('an unknown barcode needs a name and is saved as new', async () => {
  const { page } = phone;
  await signIn(page, server);
  await page.locator('#barcode').fill('4444444444444');
  await page.locator('#barcode').press('Enter');
  assert.match(await page.locator('#notice').innerText(), /nuk është në databazë/);
  await page.locator('#qty').fill('2');
  await page.locator('#next').click();
  assert.match(await page.locator('#error').innerText(), /Shkruaj emrin/);
  assert.equal(server.sheetRows().length, 0);
  await page.locator('#name').fill('Kova plastike 10L');
  await page.locator('#next').click();
  await page.locator('#toast').waitFor({ state: 'visible' });
  await waitFor(() => server.sheetRows().length === 1);
  const row = server.sheetRows()[0];
  assert.deepEqual([row[1], row[2], row[3], row[5], row[7]], ['4444444444444', 'Kova plastike 10L', 2, '', 'PO']);
});

test('with an unknown barcode, picking an existing article counts it under that article', async () => {
  const { page } = phone;
  await signIn(page, server);
  await page.locator('#barcode').fill('4444444444444');
  await page.locator('#barcode').press('Enter');
  await page.locator('#name').fill('knauf');
  await page.locator('#suggestions button[data-code="0012345"]').click();
  assert.equal(await page.locator('#name').inputValue(), 'КНАУФ 25КГ');
  assert.equal(await page.locator('#barcode').inputValue(), '4444444444444');
  await page.locator('#qty').fill('6');
  await page.locator('#next').click();
  await waitFor(() => server.sheetRows().length === 1);
  const row = server.sheetRows()[0];
  assert.deepEqual([row[1], row[2], row[5], row[6], row[7]], ['4444444444444', 'КНАУФ 25КГ', '0012345', 'Pako', '']);
});

test('searching by name offers matches and picking one fills the form', async () => {
  const { page } = phone;
  await signIn(page, server);
  await page.locator('#name').fill('ingco');
  const options = page.locator('#suggestions button[data-code]');
  await options.first().waitFor({ state: 'visible' });
  assert.equal(await options.count(), 2);
  await page.locator('#suggestions button[data-code="212058"]').click();
  assert.equal(await page.locator('#name').inputValue(), 'ШПАКЛИ ИНГЦО 150 ХПУТ08150');
  assert.equal(await page.locator('#barcode').inputValue(), '6925582106152');
  assert.equal(await activeId(page), 'qty');
  await page.locator('#qty').fill('3');
  await page.locator('#next').click();
  await waitFor(() => server.sheetRows().length === 1);
  assert.equal(server.sheetRows()[0][5], '212058');
});

test('a typed name that matches existing articles is not saved as new by accident', async () => {
  const { page } = phone;
  await signIn(page, server);
  await page.locator('#name').fill('ingco');
  await page.locator('#qty').fill('1');
  await page.locator('#next').click();
  assert.match(await page.locator('#error').innerText(), /Zgjidh artikullin nga lista/);
  assert.equal(server.sheetRows().length, 0);
  await page.locator('#suggestions button[data-new]').click();
  await page.locator('#next').click();
  await waitFor(() => server.sheetRows().length === 1);
  assert.deepEqual([server.sheetRows()[0][2], server.sheetRows()[0][7]], ['ingco', 'PO']);
});

test('quantity with a comma is stored as a number, an empty quantity is refused', async () => {
  const { page } = phone;
  await signIn(page, server);
  await register(page, { barcode: '5901234123457' });
  assert.match(await page.locator('#error').innerText(), /Shkruaj sasinë/);
  assert.equal(server.sheetRows().length, 0);
  await page.locator('#qty').fill('2,5');
  await page.locator('#next').click();
  await waitFor(() => server.sheetRows().length === 1);
  assert.equal(server.sheetRows()[0][3], 2.5);
  assert.equal(server.sheetRows()[0][6], 'm2');
});

test('a double tap on Next saves once and shows no error', async () => {
  const { page } = phone;
  await signIn(page, server);
  await page.locator('#barcode').fill('6928073673348');
  await page.locator('#barcode').press('Enter');
  await page.locator('#qty').fill('4');
  await page.locator('#next').dblclick();
  await page.locator('#toast').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#error').isVisible(), false);
  await waitFor(() => server.sheetRows().length === 1);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(server.sheetRows().length, 1);
});

test('a second phone sees the first phone\'s record in its list', async () => {
  const { page } = phone;
  await signIn(page, server, 'Arta');
  await register(page, { barcode: '6928073673348', qty: '4' });
  await waitFor(() => server.sheetRows().length === 1);
  const other = await openPhone(browser, server);
  await signIn(other.page, server, 'Besim');
  await other.page.locator('#tab-list').click();
  await other.page.locator('#list li:not(.empty)').first().waitFor({ state: 'visible' });
  assert.match(await other.page.locator('#list li:not(.empty)').first().innerText(), /Arta/);
  assert.deepEqual(other.errors, []);
  await other.context.close();
});

test('without the server a record waits on the phone, survives a reload and is sent later', async () => {
  const { page } = phone;
  await signIn(page, server);
  server.state.apiUp = false;
  await register(page, { barcode: '6928073673348', qty: '7' });
  await page.locator('#toast').waitFor({ state: 'visible' });
  await page.locator('#pending').waitFor({ state: 'visible' });
  assert.match(await page.locator('#pending').innerText(), /1 në pritje/);
  await page.reload();
  await page.locator('#pending').waitFor({ state: 'visible' });
  assert.match(await page.locator('#pending').innerText(), /1 në pritje/);
  await page.locator('#tab-list').click();
  assert.match(await page.locator('#list li:not(.empty)').first().innerText(), /në pritje/);
  await waitFor(async () => /nuk ka lidhje/.test(await page.locator('#list-count').innerText()));
  assert.equal(server.sheetRows().length, 0);
  server.state.apiUp = true;
  await page.locator('#pending').click();
  await waitFor(() => server.sheetRows().length === 1);
  await page.locator('#pending').waitFor({ state: 'hidden' });
  assert.equal(server.sheetRows()[0][3], 7);
});

test('nothing scrolls sideways on a 360 px wide phone', async () => {
  const small = await openPhone(browser, server, { viewport: { width: 360, height: 740 } });
  await signIn(small.page, server);
  await small.page.locator('#barcode').fill('6928073673348');
  await small.page.locator('#barcode').press('Enter');
  const cut = await small.page.locator('#name').evaluate((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
  assert.equal(cut, false, 'the matched article name must be fully visible');
  await register(small.page, { barcode: '6928073673348', qty: '4', note: 'shënim shumë i gjatë për të parë nëse thyhet rreshti si duhet në ekran të ngushtë' });
  const overflow = () => small.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(await overflow(), 0);
  await small.page.locator('#tab-list').click();
  await small.page.locator('#list li:not(.empty)').first().waitFor({ state: 'visible' });
  assert.equal(await overflow(), 0);
  assert.deepEqual(small.errors, []);
  await small.context.close();
});
