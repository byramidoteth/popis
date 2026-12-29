import { createIndex, fold } from './lookup.js';
import { parseQty } from './qty.js';
import { createStore } from './store.js';
import { createApi } from './api.js';
import { createSync } from './sync.js';
import { openScanner } from './scanner-ui.js';

const $ = (id) => document.getElementById(id);
const show = (el, on = true) => { el.hidden = !on; };

const MESSAGES = {
  bad_pin: 'Kodi i hyrjes nuk është i saktë.',
  network: 'Nuk ka lidhje me internetin. Provo përsëri.',
  server: 'Serveri nuk u përgjigj. Provo përsëri pas pak.',
  busy: 'Serveri është i zënë. Provo përsëri pas pak.',
  bad_request: 'Serveri nuk e pranoi kërkesën.',
};
const LIST_STEP = 200;
const SEND_EVERY_MS = 15000;
const LIST_EVERY_MS = 20000;

function safeStorage() {
  try {
    const storage = window.localStorage;
    storage.setItem('popis.probe', '1');
    storage.removeItem('popis.probe');
    return storage;
  } catch (err) {
    const memory = new Map();
    return {
      getItem: (k) => (memory.has(k) ? memory.get(k) : null),
      setItem: (k, v) => { memory.set(k, String(v)); },
      removeItem: (k) => { memory.delete(k); },
    };
  }
}

const store = createStore(safeStorage());
let settings = store.get('settings', null);
const api = createApi({ url: window.POPIS_API_URL, pin: () => (settings ? settings.pin : '') });
const sync = createSync({ api, store });

let index = null;
let current = { article: null, fromBarcode: false, confirmedNew: false };
let lastViaCamera = false;
let listLimit = LIST_STEP;
let listOpen = false;
let listState = 'idle'; // idle | loading | error
let online = true;
let toastTimer = null;

/* ---------- views ---------- */

function showSetup(message) {
  show($('view-main'), false);
  show($('view-setup'));
  show($('who'), false);
  $('setup-name').value = settings ? settings.name : '';
  $('setup-pin').value = '';
  $('setup-error').textContent = message || '';
  show($('setup-error'), !!message);
}

function showMain() {
  show($('view-setup'), false);
  show($('view-main'));
  $('who').textContent = settings.name;
  show($('who'));
  resetForm();
  refreshStatus();
}

function useArticles(rows) {
  index = createIndex(rows);
}

async function loadArticles() {
  const { articles } = await api.call('articles');
  store.set('articles', articles);
  useArticles(articles);
}

/* ---------- setup ---------- */

$('setup-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = $('setup-name').value.trim();
  const pin = $('setup-pin').value.trim();
  const fail = (text) => { $('setup-error').textContent = text; show($('setup-error')); };
  if (!name) return fail('Shkruaj emrin tënd.');
  if (!pin) return fail('Shkruaj kodin e hyrjes.');
  const previous = settings;
  settings = { name, pin };
  $('setup-go').disabled = true;
  show($('setup-error'), false);
  try {
    await loadArticles();
    store.set('settings', settings);
    showMain();
    sendNow();
  } catch (err) {
    settings = previous;
    fail(MESSAGES[err.code] || MESSAGES.server);
  } finally {
    $('setup-go').disabled = false;
  }
});

$('who').addEventListener('click', () => showSetup());

/* ---------- register form ---------- */

// The name field grows so a long article name is never cut off.
function fitName() {
  const field = $('name');
  field.style.height = 'auto';
  field.style.height = field.scrollHeight + 2 + 'px';
}

function setArticle(article, { fromBarcode }) {
  current = { article, fromBarcode, confirmedNew: false };
  $('name').value = article.name;
  $('name').readOnly = true;
  fitName();
  $('unit').textContent = article.unit;
  $('article-code').textContent = 'Shifra ' + article.code;
  show($('article-code'));
  show($('suggestions'), false);
  show($('notice'), false);
  show($('error'), false);
  if (!$('barcode').value.trim()) $('barcode').value = article.barcodes[0] || article.code;
}

function clearArticle() {
  current = { article: null, fromBarcode: false, confirmedNew: false };
  $('name').value = '';
  $('name').readOnly = false;
  fitName();
  $('unit').textContent = '';
  show($('article-code'), false);
}

function notice(text) {
  $('notice').textContent = text;
  show($('notice'), !!text);
}

function resolveBarcode({ commit, moveFocus = false }) {
  const raw = $('barcode').value.trim();
  if (!raw) {
    if (current.fromBarcode) clearArticle();
    notice('');
    return;
  }
  const hit = index.find(raw);
  if (hit) {
    setArticle(hit, { fromBarcode: true });
    if (moveFocus) $('qty').focus();
    return;
  }
  if (current.fromBarcode) clearArticle();
  if (commit && !current.article) {
    notice('Ky barkod nuk është në databazë. Zgjidh artikullin te Emri, ose shkruaj emrin dhe do të ruhet si «i ri».');
    if (moveFocus) $('name').focus();
  }
}

$('barcode').addEventListener('input', () => { lastViaCamera = false; resolveBarcode({ commit: false }); });
$('barcode').addEventListener('change', () => resolveBarcode({ commit: true }));
$('barcode').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  resolveBarcode({ commit: true, moveFocus: true });
});

function renderSuggestions() {
  const box = $('suggestions');
  box.textContent = '';
  if (current.article) return show(box, false);
  const hits = index.search($('name').value, 8);
  if (!hits.length) return show(box, false);
  for (const article of hits) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.code = article.code;
    const name = document.createElement('span');
    name.className = 's-name';
    name.textContent = article.name;
    const meta = document.createElement('span');
    meta.className = 's-meta';
    const code = document.createElement('span');
    code.textContent = 'Shifra ' + article.code;
    const unit = document.createElement('span');
    unit.textContent = article.unit;
    meta.append(code, unit);
    button.append(name, meta);
    button.addEventListener('click', () => {
      setArticle(article, { fromBarcode: false });
      $('qty').focus();
    });
    box.append(button);
  }
  const fresh = document.createElement('button');
  fresh.type = 'button';
  fresh.dataset.new = '1';
  fresh.textContent = 'Asnjë nga këta: artikull i ri';
  fresh.addEventListener('click', () => {
    current.confirmedNew = true;
    show(box, false);
    show($('error'), false);
    notice('Do të ruhet si «i ri» me emrin që shkrove.');
    $('qty').focus();
  });
  box.append(fresh);
  show(box);
}

$('name').addEventListener('input', () => {
  fitName();
  if (current.article) return;
  current.confirmedNew = false;
  renderSuggestions();
});
$('name').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault(); // one line of text; Enter moves on
  $('qty').focus();
});

function formError(text) {
  $('error').textContent = text;
  show($('error'));
}

function resetForm() {
  for (const id of ['barcode', 'qty', 'note']) $(id).value = '';
  clearArticle();
  notice('');
  show($('suggestions'), false);
  show($('error'), false);
}

function showToast() {
  const toast = $('toast');
  show(toast, false);
  void toast.offsetWidth; // restart the entrance when two saves come close together
  show(toast);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => show(toast, false), 2200);
}

$('form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!index) return;
  resolveBarcode({ commit: false });
  const typedName = $('name').value.trim();
  if (!$('barcode').value.trim() && !typedName && !$('qty').value.trim()) {
    return $('barcode').focus(); // an empty form (a second tap after saving) is not a mistake
  }
  if (!current.article) {
    if (!typedName) return formError('Shkruaj emrin e artikullit.');
    if (!current.confirmedNew && index.search(typedName, 1).length) {
      renderSuggestions();
      return formError('Zgjidh artikullin nga lista ose shtyp «Asnjë nga këta: artikull i ri».');
    }
  }
  const qty = parseQty($('qty').value);
  if (qty === null) {
    $('qty').focus();
    return formError('Shkruaj sasinë: një numër më i madh se 0.');
  }
  const barcode = $('barcode').value.trim();
  const note = $('note').value.trim();
  const article = current.article;
  sync.enqueue(article
    ? { barcode: barcode || article.barcodes[0] || article.code, code: article.code, name: article.name, unit: article.unit, qty, note, isNew: false, who: settings.name }
    : { barcode, code: '', name: typedName, unit: '', qty, note, isNew: true, who: settings.name });
  showToast();
  resetForm();
  (lastViaCamera ? $('scan') : $('barcode')).focus();
  sendNow();
});

$('clear').addEventListener('click', () => { resetForm(); $('barcode').focus(); });

$('scan').addEventListener('click', () => {
  openScanner({
    onCode(code) {
      lastViaCamera = true;
      resetForm();
      $('barcode').value = code;
      resolveBarcode({ commit: true, moveFocus: true });
    },
    onError(text) { formError(text); },
  });
});

/* ---------- sending and status ---------- */

function refreshStatus() {
  const waiting = sync.pending().length;
  $('pending').textContent = waiting + ' në pritje';
  show($('pending'), waiting > 0);
  const up = online && navigator.onLine !== false;
  $('net').textContent = up ? 'Online' : 'Pa internet';
  $('net').dataset.state = up ? 'on' : 'off';
  show($('storage-warning'), sync.degraded());
}

async function sendNow() {
  if (!settings || !sync.pending().length) return refreshStatus();
  try {
    await sync.flush();
    online = true;
    if (listOpen) pullList();
  } catch (err) {
    if (err.code === 'bad_pin') showSetup('Kodi i hyrjes është ndryshuar. Shkruaje përsëri.');
    else if (err.code === 'network') online = false;
  }
  refreshStatus();
}

$('pending').addEventListener('click', sendNow);
window.addEventListener('online', () => { online = true; sendNow(); });
window.addEventListener('offline', () => { online = false; refreshStatus(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) sendNow(); });
setInterval(sendNow, SEND_EVERY_MS);
sync.onChange(() => { refreshStatus(); if (listOpen) renderList(); });

/* ---------- list ---------- */

const formatQty = (value) => String(value).replace('.', ',');

function listItem({ name, barcode, qty, unit, note, meta, tags }) {
  const li = document.createElement('li');
  const top = document.createElement('div');
  top.className = 'item__top';
  const title = document.createElement('span');
  title.className = 'item__name';
  title.textContent = name;
  for (const [kind, text] of tags) {
    const tag = document.createElement('span');
    tag.className = 'tag tag--' + kind;
    tag.textContent = text;
    title.append(tag);
  }
  const amount = document.createElement('span');
  amount.className = 'item__qty';
  amount.textContent = formatQty(qty) + ' ';
  const small = document.createElement('small');
  small.textContent = unit;
  amount.append(small);
  top.append(title, amount);
  const line = document.createElement('div');
  line.className = 'item__meta';
  line.textContent = [barcode, meta].filter(Boolean).join('  ');
  li.append(top, line);
  if (note) {
    const extra = document.createElement('div');
    extra.className = 'item__note';
    extra.textContent = note;
    li.append(extra);
  }
  return li;
}

function renderList() {
  const list = $('list');
  const query = fold($('list-search').value);
  const matches = (parts) => !query || fold(parts.join(' ')).includes(query);
  const items = [];
  for (const e of sync.pending().slice().reverse()) {
    if (matches([e.name, e.barcode, e.code, e.note, e.who])) {
      items.push({ name: e.name, barcode: e.barcode, qty: e.qty, unit: e.unit, note: e.note, meta: e.who, tags: [['wait', 'në pritje'], ...(e.isNew ? [['new', 'i ri']] : [])] });
    }
  }
  for (const e of sync.refused().slice().reverse()) {
    if (matches([e.name, e.barcode, e.note])) {
      items.push({ name: e.name, barcode: e.barcode, qty: e.qty, unit: e.unit, note: e.note, meta: e.who, tags: [['refused', 'nuk u pranua']] });
    }
  }
  const rows = sync.entries();
  for (let i = rows.length - 1; i >= 0; i--) {
    const [nr, barcode, name, qty, note, code, unit, isNew, who, at] = rows[i];
    if (matches([name, barcode, code, note, who])) {
      items.push({ name, barcode, qty, unit, note, meta: ['Nr. ' + nr, who, at].filter(Boolean).join(', '), tags: isNew ? [['new', 'i ri']] : [] });
    }
  }

  list.textContent = '';
  for (const item of items.slice(0, listLimit)) list.append(listItem(item));
  if (!items.length) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = listState === 'loading' ? 'Duke ngarkuar listën…'
      : listState === 'error' ? 'Lista nuk u ngarkua. Kontrollo internetin.'
        : query ? 'Asnjë regjistrim nuk përputhet me kërkimin.' : 'Ende nuk ka regjistrime.';
    list.append(empty);
  }
  show($('list-more'), items.length > listLimit);
  const total = rows.length + sync.pending().length;
  $('list-count').textContent = listState === 'error'
    ? 'Lista mund të mos jetë e plotë: nuk ka lidhje.'
    : total ? total + (total === 1 ? ' regjistrim gjithsej' : ' regjistrime gjithsej') : '';
}

async function pullList() {
  if (!settings) return;
  if (!sync.entries().length) listState = 'loading';
  renderList();
  try {
    await sync.pull();
    listState = 'idle';
    online = true;
  } catch (err) {
    listState = 'error';
    if (err.code === 'network') online = false;
  }
  refreshStatus();
  renderList();
}

function selectTab(name) {
  listOpen = name === 'list';
  $('tab-register').setAttribute('aria-selected', String(!listOpen));
  $('tab-list').setAttribute('aria-selected', String(listOpen));
  show($('panel-register'), !listOpen);
  show($('panel-list'), listOpen);
  if (listOpen) { listLimit = LIST_STEP; pullList(); }
}

$('tab-register').addEventListener('click', () => selectTab('register'));
$('tab-list').addEventListener('click', () => selectTab('list'));
$('list-search').addEventListener('input', () => { listLimit = LIST_STEP; renderList(); });
$('list-more').addEventListener('click', () => { listLimit += LIST_STEP; renderList(); });
setInterval(() => { if (listOpen && !document.hidden) pullList(); }, LIST_EVERY_MS);

/* ---------- start ---------- */

function start() {
  const cached = store.get('articles', null);
  if (settings && cached) {
    useArticles(cached);
    showMain();
    sendNow();
    loadArticles().catch((err) => {
      if (err.code === 'bad_pin') showSetup('Kodi i hyrjes është ndryshuar. Shkruaje përsëri.');
    });
  } else {
    showSetup();
  }
  refreshStatus();
}

start();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* the page works without it, only not offline */ });
}
