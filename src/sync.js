// The send queue and the shared list.
// A record is written to the phone first, then sent. It leaves the queue only
// when the server has answered with its row number, so a lost answer means a
// retry, and the server refuses the duplicate by id.
const BATCH = 50;
const MAX_PULL_ROUNDS = 100;

function newId() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Date.now().toString(16) + '-' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function createSync({ api, store }) {
  let queue = store.get('queue', []);
  let refusedList = store.get('refused', []);
  let rows = [];
  let storageFailed = false;
  let flushing = null;
  const listeners = [];

  const notify = () => listeners.forEach((fn) => fn());
  const persist = () => {
    const ok = store.set('queue', queue) && store.set('refused', refusedList);
    storageFailed = !ok;
  };

  function enqueue(draft) {
    const entry = { ...draft, id: newId() };
    queue = [...queue, entry];
    persist();
    notify();
    return entry;
  }

  async function sendAll() {
    let sent = 0;
    while (queue.length) {
      const batch = queue.slice(0, BATCH);
      const { results } = await api.call('add', { entries: batch });
      const answered = new Map(results.map((r) => [r.id, r]));
      const stillWaiting = [];
      for (const entry of queue) {
        const result = answered.get(entry.id);
        if (!result || !batch.includes(entry)) stillWaiting.push(entry);
        else if (result.error) refusedList = [...refusedList, entry];
        else sent += 1;
      }
      const progressed = stillWaiting.length < queue.length;
      queue = stillWaiting;
      persist();
      notify();
      if (!progressed) break; // the server answered but took nothing: do not spin
    }
    return sent;
  }

  function flush() {
    if (!flushing) {
      flushing = sendAll().finally(() => { flushing = null; });
    }
    return flushing;
  }

  async function pull() {
    for (let round = 0; round < MAX_PULL_ROUNDS; round++) {
      const answer = await api.call('entries', { after: rows.length });
      if (answer.total < rows.length) { // rows were removed on the PC: start over
        rows = [];
        continue;
      }
      if (answer.rows.length) rows = rows.concat(answer.rows);
      if (rows.length >= answer.total || !answer.rows.length) break;
    }
    notify();
  }

  return {
    enqueue,
    flush,
    pull,
    pending: () => queue.slice(),
    refused: () => refusedList.slice(),
    clearRefused() { refusedList = []; persist(); notify(); },
    entries: () => rows,
    degraded: () => storageFailed,
    onChange(fn) { listeners.push(fn); },
  };
}
