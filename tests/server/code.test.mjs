import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, loadCode } from './fake-gas.mjs';

const PIN = '482913';
const ARTICLES = [
  { code: '0012345', name: 'ЛЕПАК', unit: 'Kom', barcodes: ['590779830387541546516518'] },
  { code: '6928073673348', name: 'БОНСЕК стари', status: 'I papërdorur', mainCode: '10139026' },
  { code: '10139026', name: 'БОНСЕК ИНГЦО', unit: 'Pako', barcodes: ['6928073673348', 'ANKER 12X120'] },
];
const entry = (over = {}) => ({
  id: 'id-1', barcode: '6928073673348', code: '10139026', name: 'БОНСЕК ИНГЦО', unit: 'Pako',
  qty: 3, note: '', isNew: false, who: 'Arta', ...over,
});
const setup = (opts = {}) => loadCode(makeEnv({ articles: ARTICLES, pin: PIN, ...opts }));

test('a wrong or missing access code is refused and nothing is written', () => {
  const api = setup();
  assert.deepEqual(api.call({ action: 'add', pin: '000000', entries: [entry()] }), { ok: false, error: 'bad_pin' });
  assert.deepEqual(api.call({ action: 'articles' }), { ok: false, error: 'bad_pin' });
  assert.equal(api.env.popis().rows().length, 1);
});

test('an empty access code in the settings never opens the door', () => {
  const api = setup({ pin: '' });
  assert.deepEqual(api.call({ action: 'ping', pin: '' }), { ok: false, error: 'bad_pin' });
});

test('a body that is not JSON is a bad request', () => {
  const api = setup();
  assert.deepEqual(api.call('not json'), { ok: false, error: 'bad_request' });
  assert.deepEqual(api.call({ action: 'nope', pin: PIN }), { ok: false, error: 'bad_request' });
});

test('ping names the active sheet', () => {
  assert.deepEqual(setup().call({ action: 'ping', pin: PIN }), { ok: true, sheet: 'Popis 2026' });
});

test('articles returns only active ones with barcodes as string lists', () => {
  const res = setup().call({ action: 'articles', pin: PIN });
  assert.deepEqual(res, {
    ok: true,
    articles: [
      ['0012345', 'ЛЕПАК', 'Kom', ['590779830387541546516518']],
      ['10139026', 'БОНСЕК ИНГЦО', 'Pako', ['6928073673348', 'ANKER 12X120']],
    ],
  });
});

test('add writes numbered rows with the eleven columns in order', () => {
  const api = setup();
  const res = api.call({
    action: 'add', pin: PIN,
    entries: [entry(), entry({ id: 'id-2', barcode: '111', code: '', name: 'Kova e re', unit: '', qty: 2.5, note: 'rafti 3', isNew: true })],
  });
  assert.deepEqual(res, { ok: true, results: [{ id: 'id-1', nr: 1 }, { id: 'id-2', nr: 2 }] });
  assert.deepEqual(api.env.popis().rows().slice(1), [
    [1, '6928073673348', 'БОНСЕК ИНГЦО', 3, '', '10139026', 'Pako', '', 'Arta', '29.12.2026 10:15:00', 'id-1'],
    [2, '111', 'Kova e re', 2.5, 'rafti 3', '', '', 'PO', 'Arta', '29.12.2026 10:15:00', 'id-2'],
  ]);
});

test('a second add continues the numbering', () => {
  const api = setup();
  api.call({ action: 'add', pin: PIN, entries: [entry()] });
  const res = api.call({ action: 'add', pin: PIN, entries: [entry({ id: 'id-2' })] });
  assert.deepEqual(res.results, [{ id: 'id-2', nr: 2 }]);
});

test('sending the same record again returns its number and adds no row', () => {
  const api = setup();
  api.call({ action: 'add', pin: PIN, entries: [entry(), entry({ id: 'id-2' })] });
  const res = api.call({ action: 'add', pin: PIN, entries: [entry({ id: 'id-2' }), entry({ id: 'id-3' })] });
  assert.deepEqual(res.results, [{ id: 'id-2', nr: 2 }, { id: 'id-3', nr: 3 }]);
  assert.equal(api.env.popis().rows().length, 4);
});

test('the same id twice in one batch is written once', () => {
  const api = setup();
  const res = api.call({ action: 'add', pin: PIN, entries: [entry(), entry()] });
  assert.deepEqual(res.results, [{ id: 'id-1', nr: 1 }, { id: 'id-1', nr: 1 }]);
  assert.equal(api.env.popis().rows().length, 2);
});

test('barcodes, codes, names, notes and times stay text exactly as sent', () => {
  const api = setup();
  api.call({
    action: 'add', pin: PIN,
    entries: [entry({ barcode: '0012345', code: '000826', name: '12', note: '15.01', who: '7' }),
      entry({ id: 'id-2', barcode: '590779830387541546516518' })],
  });
  const [first, second] = api.env.popis().rows().slice(1);
  assert.deepEqual([first[1], first[2], first[4], first[5], first[8], first[9]],
    ['0012345', '12', '15.01', '000826', '7', '29.12.2026 10:15:00']);
  assert.equal(second[1], '590779830387541546516518');
});

test('quantity is stored as a number', () => {
  const api = setup();
  api.call({ action: 'add', pin: PIN, entries: [entry({ qty: 2.5 })] });
  assert.equal(api.env.popis().rows()[1][3], 2.5);
});

test('a record with a bad quantity or no name is refused without blocking the others', () => {
  const api = setup();
  const res = api.call({
    action: 'add', pin: PIN,
    entries: [entry({ id: 'a', qty: 0 }), entry({ id: 'b', qty: '3' }), entry({ id: 'c', qty: -1 }),
      entry({ id: 'd', name: '  ' }), entry({ id: 'e' }), entry({ id: '' })],
  });
  assert.deepEqual(res.results, [
    { id: 'a', error: 'bad_request' }, { id: 'b', error: 'bad_request' }, { id: 'c', error: 'bad_request' },
    { id: 'd', error: 'bad_request' }, { id: 'e', nr: 1 }, { id: '', error: 'bad_request' },
  ]);
  assert.equal(api.env.popis().rows().length, 2);
});

test('add without a list of records is a bad request', () => {
  const api = setup();
  assert.deepEqual(api.call({ action: 'add', pin: PIN }), { ok: false, error: 'bad_request' });
  assert.deepEqual(api.call({ action: 'add', pin: PIN, entries: [] }), { ok: false, error: 'bad_request' });
});

test('numbering continues after the highest number even if rows were deleted on the PC', () => {
  const api = setup();
  api.call({ action: 'add', pin: PIN, entries: [entry(), entry({ id: 'id-2' }), entry({ id: 'id-3' })] });
  api.env.popis().grid.splice(1, 1); // PC user deletes the first record
  const res = api.call({ action: 'add', pin: PIN, entries: [entry({ id: 'id-4' })] });
  assert.deepEqual(res.results, [{ id: 'id-4', nr: 4 }]);
});

test('entries returns the rows after a position together with the total', () => {
  const api = setup();
  api.call({ action: 'add', pin: PIN, entries: [entry(), entry({ id: 'id-2', qty: 7 }), entry({ id: 'id-3' })] });
  const res = api.call({ action: 'entries', pin: PIN, after: 1 });
  assert.equal(res.ok, true);
  assert.equal(res.total, 3);
  assert.deepEqual(res.rows.map((r) => [r[0], r[3], r[10]]), [[2, 7, 'id-2'], [3, 3, 'id-3']]);
  assert.deepEqual(api.call({ action: 'entries', pin: PIN, after: 3 }), { ok: true, total: 3, rows: [] });
  assert.deepEqual(api.call({ action: 'entries', pin: PIN, after: 9 }), { ok: true, total: 3, rows: [] });
});

test('entries on an empty sheet is an empty list', () => {
  assert.deepEqual(setup().call({ action: 'entries', pin: PIN, after: 0 }), { ok: true, total: 0, rows: [] });
});

test('when the lock cannot be taken the answer is busy and nothing is written', () => {
  const api = setup();
  api.env.lockAvailable = false;
  assert.deepEqual(api.call({ action: 'add', pin: PIN, entries: [entry()] }), { ok: false, error: 'busy' });
  assert.equal(api.env.popis().rows().length, 1);
});

test('the lock is released after a write and after a failure', () => {
  const api = setup();
  api.call({ action: 'add', pin: PIN, entries: [entry()] });
  assert.equal(api.env.locksHeld, 0);
  api.env.sheets.delete('Popis 2026');
  assert.deepEqual(api.call({ action: 'add', pin: PIN, entries: [entry({ id: 'x' })] }), { ok: false, error: 'server' });
  assert.equal(api.env.locksHeld, 0);
});

test('the article sheet is never written', () => {
  const api = setup();
  const before = JSON.stringify(api.env.sheet('Artikujt').rows());
  api.call({ action: 'articles', pin: PIN });
  api.call({ action: 'add', pin: PIN, entries: [entry()] });
  api.call({ action: 'entries', pin: PIN, after: 0 });
  assert.equal(JSON.stringify(api.env.sheet('Artikujt').rows()), before);
  assert.equal(api.env.sheet('Artikujt').writes, 0);
});

test('doGet answers without data', () => {
  assert.deepEqual(JSON.parse(setup().doGet().getContent()), { ok: true, app: 'popis' });
});

const summaryFormula = (api) => api.env.sheet('Shuma').getRange(2, 1).getFormula();

test('the first write puts the per-article totals formula into the Shuma sheet', () => {
  const api = setup();
  assert.equal(summaryFormula(api), '');
  api.call({ action: 'add', pin: PIN, entries: [entry()] });
  assert.equal(summaryFormula(api),
    "=IFERROR(QUERY('Popis 2026'!D2:F,\"select F, sum(D) where F is not null group by F label sum(D) ''\",0))");
});

test('ping also puts the totals formula in place', () => {
  const api = setup();
  api.call({ action: 'ping', pin: PIN });
  assert.match(summaryFormula(api), /QUERY\('Popis 2026'!D2:F,/);
});

test('where arguments are separated by semicolons the formula is written with semicolons', () => {
  const api = setup({ separator: ';' });
  api.call({ action: 'add', pin: PIN, entries: [entry()] });
  assert.match(summaryFormula(api), /QUERY\('Popis 2026'!D2:F;"select .*";0\)\)$/);
  assert.equal(api.env.sheet('Shuma').getRange(2, 1).getDisplayValue(), '');
});

test('a totals formula that is already right is left alone', () => {
  const api = setup();
  api.call({ action: 'add', pin: PIN, entries: [entry()] });
  api.call({ action: 'add', pin: PIN, entries: [entry({ id: 'id-2' })] });
  api.call({ action: 'ping', pin: PIN });
  assert.equal(api.env.sheet('Shuma').formulaWrites, 1);
});

test('a leftover formula that is not the totals query is replaced', () => {
  const api = setup();
  api.env.sheet('Shuma').getRange(2, 1).setFormula('=IFERROR(__xludf.DUMMYFUNCTION("QUERY(...)"),"")');
  api.call({ action: 'ping', pin: PIN });
  assert.match(summaryFormula(api), /^=IFERROR\(QUERY\('Popis 2026'!D2:F,/);
});

test('when the active sheet changes the totals follow it', () => {
  const api = setup();
  api.call({ action: 'ping', pin: PIN });
  const next = api.env.popis().constructor;
  const sheet = new next('Popis 2027');
  sheet.seed([['Nr.', 'Barkodi', 'Emri', 'Sasia', 'Shënim', 'Shifra', 'Njësia', 'I ri', 'Kush', 'Koha', 'ID']], 'General');
  api.env.sheets.set('Popis 2027', sheet);
  api.env.sheet('Cilësimet').getRange(1, 2).setValues([['Popis 2027']]);
  api.call({ action: 'add', pin: PIN, entries: [entry()] });
  assert.match(summaryFormula(api), /QUERY\('Popis 2027'!D2:F,/);
  assert.equal(sheet.rows().length, 2);
  assert.equal(api.env.popis().rows().length, 1);
});

test('a workbook without the Shuma sheet still accepts records', () => {
  const api = setup({ summarySheet: false });
  assert.deepEqual(api.call({ action: 'add', pin: PIN, entries: [entry()] }).results, [{ id: 'id-1', nr: 1 }]);
});
