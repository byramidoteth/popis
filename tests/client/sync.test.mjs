import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../../src/store.js';
import { createApi, ApiError } from '../../src/api.js';
import { createSync } from '../../src/sync.js';
import { PIN, fakeStorage, fakeBackend, draft } from './helpers.mjs';

function rig({ storage = fakeStorage(), backend = fakeBackend(), pin = PIN } = {}) {
  const store = createStore(storage);
  const api = createApi({ url: 'https://script.example/exec', pin: () => pin, fetchImpl: backend.fetchImpl, timeoutMs: 200 });
  return { storage, backend, store, api, sync: createSync({ api, store }) };
}

test('a record is stored on the phone before anything is sent', () => {
  const { sync, storage, backend } = rig();
  const saved = sync.enqueue(draft());
  assert.ok(saved.id.length >= 16);
  assert.equal(backend.control.calls.length, 0);
  assert.deepEqual(JSON.parse(storage.map.get('popis.queue')).map((e) => e.id), [saved.id]);
  assert.equal(sync.pending().length, 1);
});

test('every record gets its own id', () => {
  const { sync } = rig();
  assert.notEqual(sync.enqueue(draft()).id, sync.enqueue(draft()).id);
});

test('flush sends everything waiting in one request and empties the queue', async () => {
  const { sync, backend, storage } = rig();
  sync.enqueue(draft());
  sync.enqueue(draft({ qty: 5 }));
  assert.equal(await sync.flush(), 2);
  assert.equal(backend.control.calls.filter((c) => c.action === 'add').length, 1);
  assert.deepEqual(backend.sheetRows().map((r) => r[3]), [2, 5]);
  assert.equal(sync.pending().length, 0);
  assert.deepEqual(JSON.parse(storage.map.get('popis.queue')), []);
});

test('with no connection the records stay and are sent once later', async () => {
  const { sync, backend } = rig();
  sync.enqueue(draft());
  backend.control.offline = true;
  await assert.rejects(sync.flush(), (e) => e instanceof ApiError && e.code === 'network');
  assert.equal(sync.pending().length, 1);
  backend.control.offline = false;
  assert.equal(await sync.flush(), 1);
  assert.equal(backend.sheetRows().length, 1);
});

test('a lost answer after the server wrote the row does not create a second row', async () => {
  const { sync, backend } = rig();
  sync.enqueue(draft());
  backend.control.dropNextResponse = true;
  await assert.rejects(sync.flush(), (e) => e.code === 'network');
  assert.equal(backend.sheetRows().length, 1);
  assert.equal(sync.pending().length, 1);
  assert.equal(await sync.flush(), 1);
  assert.equal(backend.sheetRows().length, 1);
  assert.equal(sync.pending().length, 0);
});

test('waiting records survive a page reload', async () => {
  const first = rig();
  const saved = first.sync.enqueue(draft());
  const second = rig({ storage: first.storage, backend: first.backend });
  assert.deepEqual(second.sync.pending().map((e) => e.id), [saved.id]);
  assert.equal(await second.sync.flush(), 1);
  assert.equal(first.backend.sheetRows()[0][10], saved.id);
});

test('a wrong access code keeps the records and reports bad_pin', async () => {
  const { sync } = rig({ pin: '000000' });
  sync.enqueue(draft());
  await assert.rejects(sync.flush(), (e) => e.code === 'bad_pin');
  assert.equal(sync.pending().length, 1);
});

test('a record the server refuses leaves the queue and is listed as refused', async () => {
  const { sync, backend } = rig();
  sync.enqueue(draft({ qty: 0 }));
  const good = sync.enqueue(draft());
  assert.equal(await sync.flush(), 1);
  assert.equal(sync.pending().length, 0);
  assert.equal(sync.refused().length, 1);
  assert.equal(sync.refused()[0].qty, 0);
  assert.deepEqual(backend.sheetRows().map((r) => r[10]), [good.id]);
});

test('two flushes at the same time send the batch once', async () => {
  const { sync, backend } = rig();
  sync.enqueue(draft());
  await Promise.all([sync.flush(), sync.flush()]);
  assert.equal(backend.control.calls.filter((c) => c.action === 'add').length, 1);
  assert.equal(backend.sheetRows().length, 1);
});

test('a long queue is sent in batches of fifty', async () => {
  const { sync, backend } = rig();
  for (let i = 0; i < 120; i++) sync.enqueue(draft({ qty: i + 1 }));
  assert.equal(await sync.flush(), 120);
  assert.deepEqual(backend.control.calls.filter((c) => c.action === 'add').map((c) => c.entries.length), [50, 50, 20]);
  assert.equal(backend.sheetRows().length, 120);
});

test('when the phone cannot store, the record is kept in memory and the app says so', async () => {
  const { sync, storage } = rig({ storage: fakeStorage({ failWrites: true }) });
  sync.enqueue(draft());
  assert.equal(sync.pending().length, 1);
  assert.equal(sync.degraded(), true);
  storage.failWrites = false;
  assert.equal(await sync.flush(), 1);
});

test('pull brings only the rows the phone does not have yet', async () => {
  const { sync, backend } = rig();
  sync.enqueue(draft());
  await sync.flush();
  await sync.pull();
  assert.equal(sync.entries().length, 1);
  sync.enqueue(draft({ qty: 9 }));
  await sync.flush();
  backend.control.calls.length = 0;
  await sync.pull();
  assert.deepEqual(backend.control.calls.map((c) => [c.action, c.after]), [['entries', 1]]);
  assert.deepEqual(sync.entries().map((r) => r[3]), [2, 9]);
});

test('pull starts over when rows were removed from the sheet', async () => {
  const { sync, backend } = rig();
  for (let i = 1; i <= 3; i++) sync.enqueue(draft({ qty: i }));
  await sync.flush();
  await sync.pull();
  backend.server.env.popis().grid.splice(1, 1);
  await sync.pull();
  assert.deepEqual(sync.entries().map((r) => r[3]), [2, 3]);
});

test('listeners hear about changes', async () => {
  const { sync } = rig();
  let heard = 0;
  sync.onChange(() => { heard += 1; });
  sync.enqueue(draft());
  await sync.flush();
  assert.ok(heard >= 2);
});

test('api: a page that is not JSON, or an HTTP error, is a server error', async () => {
  const { api, backend } = rig();
  backend.control.garbage = true;
  await assert.rejects(api.call('ping'), (e) => e instanceof ApiError && e.code === 'server');
  backend.control.garbage = false;
  backend.control.status = 500;
  await assert.rejects(api.call('ping'), (e) => e.code === 'server');
});

test('api: a request that never answers ends as a network error', async () => {
  const api = createApi({
    url: 'x', pin: () => PIN, timeoutMs: 30,
    fetchImpl: (url, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }),
  });
  await assert.rejects(api.call('ping'), (e) => e.code === 'network');
});

test('api: sends the action, the access code and the payload as text/plain JSON', async () => {
  const { api, backend } = rig();
  let seen;
  const original = backend.fetchImpl;
  const spy = createApi({ url: 'https://script.example/exec', pin: () => PIN, fetchImpl: (url, init) => { seen = { url, init }; return original(url, init); } });
  assert.deepEqual(await spy.call('ping'), { ok: true, sheet: 'Popis 2026' });
  assert.equal(seen.url, 'https://script.example/exec');
  assert.equal(seen.init.method, 'POST');
  assert.match(seen.init.headers['Content-Type'], /^text\/plain/);
  assert.deepEqual(JSON.parse(seen.init.body), { action: 'ping', pin: PIN });
  assert.ok(api);
});

test('store: reads fall back when nothing or rubbish is stored', () => {
  const storage = fakeStorage();
  const store = createStore(storage);
  assert.equal(store.get('missing', 7), 7);
  storage.map.set('popis.bad', '{not json');
  assert.deepEqual(store.get('bad', []), []);
  assert.equal(store.set('x', { a: 1 }), true);
  assert.deepEqual(store.get('x'), { a: 1 });
  store.remove('x');
  assert.equal(store.get('x', null), null);
});
