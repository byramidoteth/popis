import { makeEnv, loadCode } from '../server/fake-gas.mjs';

export const PIN = '482913';
export const ARTICLES = [
  { code: '10139026', name: 'БОНСЕК ИНГЦО', unit: 'Pako', barcodes: ['6928073673348'] },
  { code: '0012345', name: 'ЛЕПАК', unit: 'Kom', barcodes: [] },
];

export function fakeStorage({ failWrites = false } = {}) {
  const map = new Map();
  return {
    map,
    failWrites,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem(k, v) { if (this.failWrites) throw new Error('QuotaExceededError'); map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

// A fetch that runs the real Code.gs on the fake spreadsheet.
export function fakeBackend() {
  const server = loadCode(makeEnv({ articles: ARTICLES, pin: PIN }));
  const control = { offline: false, dropNextResponse: false, calls: [], status: 200, garbage: false };
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    control.calls.push(body);
    if (control.offline) throw new TypeError('Failed to fetch');
    const data = server.call(init.body);
    if (control.dropNextResponse) { control.dropNextResponse = false; throw new TypeError('timed out'); }
    if (control.garbage) return { ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <'); } };
    return { ok: control.status === 200, status: control.status, json: async () => data };
  };
  return { server, control, fetchImpl, sheetRows: () => server.env.popis().rows().slice(1) };
}

export const draft = (over = {}) => ({
  barcode: '6928073673348', code: '10139026', name: 'БОНСЕК ИНГЦО', unit: 'Pako', qty: 2, note: '', isNew: false, who: 'Arta', ...over,
});
