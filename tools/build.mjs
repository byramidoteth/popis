// Bundles the page into dist/. Run: node tools/build.mjs
import { build } from 'esbuild';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const from = (...p) => path.join(ROOT, ...p);
const to = (...p) => path.join(DIST, ...p);

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(to('fonts'), { recursive: true });
fs.mkdirSync(to('vendor'), { recursive: true });

await build({
  entryPoints: [from('src', 'main.js')],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  outfile: to('app.js'),
  legalComments: 'none',
  logLevel: 'warning',
});

fs.copyFileSync(from('src', 'styles.css'), to('styles.css'));
fs.copyFileSync(from('config.js'), to('config.js'));
fs.copyFileSync(from('manifest.webmanifest'), to('manifest.webmanifest'));
for (const subset of ['latin', 'latin-ext', 'cyrillic']) {
  const file = `geologica-${subset}-wght-normal.woff2`;
  fs.copyFileSync(from('node_modules', '@fontsource-variable', 'geologica', 'files', file), to('fonts', file));
}
const wasm = from('node_modules', 'zxing-wasm', 'dist', 'reader', 'zxing_reader.wasm');
if (fs.existsSync(wasm)) fs.copyFileSync(wasm, to('vendor', 'zxing_reader.wasm'));
for (const name of fs.existsSync(from('public')) ? fs.readdirSync(from('public')) : []) {
  fs.copyFileSync(from('public', name), to(name));
}

// One version stamp for everything that is cached, so a new build replaces the old one.
const hash = crypto.createHash('sha256');
for (const name of ['app.js', 'styles.css']) hash.update(fs.readFileSync(to(name)));
const version = hash.digest('hex').slice(0, 10);
for (const name of ['index.html', 'sw.js']) {
  if (!fs.existsSync(from(name))) continue;
  fs.writeFileSync(to(name), fs.readFileSync(from(name), 'utf8').replaceAll('__VERSION__', version));
}
fs.writeFileSync(to('.nojekyll'), '');
console.log(`built dist/ (version ${version})`);
