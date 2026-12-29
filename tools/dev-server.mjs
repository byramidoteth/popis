// Local stand-in for the two hosted parts: serves dist/ like GitHub Pages and
// answers /api by running the real apps-script/Code.gs on an in-memory sheet.
//   node tools/dev-server.mjs        → http://localhost:8765 (real articles if private/seed.json exists)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeEnv, loadCode } from '../tests/server/fake-gas.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm',
  '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml',
};

export const FIXTURE_ARTICLES = [
  { code: '10139026', name: 'БОНСЕК ИНГЦО 300ММ ХХФ3008', unit: 'Kom', barcodes: ['6928073673348'] },
  { code: '212058', name: 'ШПАКЛИ ИНГЦО 150 ХПУТ08150', unit: 'Kom', barcodes: ['6925582106152'] },
  { code: '0012345', name: 'КНАУФ 25КГ', unit: 'Pako', barcodes: [] },
  { code: '224823', name: 'ГЛЕТАРИЦА 130Х480', unit: 'm2', barcodes: ['5901234123457'] },
  { code: '6928073673348', name: 'БОНСЕК стари', status: 'I papërdorur', mainCode: '10139026' },
];

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

export async function startServer({ port = 0, articles = FIXTURE_ARTICLES, pin = '482913', dist = path.join(ROOT, 'dist') } = {}) {
  const backend = loadCode(makeEnv({ articles, pin }));
  const state = { apiUp: true, apiCalls: 0 };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api') {
      const body = await readBody(req);
      state.apiCalls += 1;
      if (!state.apiUp) { req.socket.destroy(); return; }
      const out = req.method === 'POST' ? backend.doPost({ postData: { contents: body } }) : backend.doGet();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
      res.end(out.getContent());
      return;
    }
    if (url.pathname === '/config.js') {
      res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-store' });
      res.end("window.POPIS_API_URL = '/api';\n");
      return;
    }
    const relative = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname;
    const file = path.join(dist, path.normalize(relative));
    if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return {
    url: `http://localhost:${server.address().port}/`,
    pin,
    state,
    sheetRows: () => backend.env.popis().rows().slice(1),
    removeSheetRow: (index) => backend.env.popis().grid.splice(index + 1, 1),
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); }),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const seedPath = path.join(ROOT, 'private', 'seed.json');
  const articles = fs.existsSync(seedPath)
    ? JSON.parse(fs.readFileSync(seedPath, 'utf8')).map(([code, name, unit, barcodes]) => ({ code, name, unit, barcodes }))
    : FIXTURE_ARTICLES;
  const s = await startServer({ port: Number(process.env.PORT) || 8765, articles });
  console.log(`popis dev server: ${s.url}  (${articles.length} articles, access code ${s.pin})`);
}
