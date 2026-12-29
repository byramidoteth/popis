// Article lookup by barcode/code and search by name.

const CYRILLIC = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ѓ: 'g', ђ: 'd', е: 'e', ж: 'z', з: 'z', ѕ: 'z', и: 'i', й: 'i', ј: 'j',
  к: 'k', л: 'l', љ: 'l', м: 'm', н: 'n', њ: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', ќ: 'k', ћ: 'c', у: 'u',
  ф: 'f', х: 'h', ц: 'c', ч: 'c', џ: 'x', ш: 's', щ: 's', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'u', я: 'a',
};
const LATIN = { ë: 'e', ç: 'c', š: 's', č: 'c', ć: 'c', ž: 'z', đ: 'd', w: 'v', q: 'k' };
const DIGRAPHS = [['sh', 's'], ['ch', 'c'], ['zh', 'z'], ['xh', 'x'], ['nj', 'n'], ['lj', 'l']];

// One spelling for Cyrillic and Latin, so "ingco" finds "ИНГЦО" and "inox" finds "ИНОЏ".
export function fold(text) {
  let out = '';
  for (const ch of String(text ?? '').toLowerCase()) {
    if (ch in CYRILLIC) out += CYRILLIC[ch];
    else if (ch in LATIN) out += LATIN[ch];
    else out += ch;
  }
  for (const [from, to] of DIGRAPHS) out = out.split(from).join(to);
  return out
    .replace(/[jy]/g, 'i')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeCode(raw) {
  return String(raw ?? '').trim().toUpperCase();
}

function variants(key) {
  const out = [key];
  if (/^\d{12}$/.test(key)) out.push('0' + key); // UPC-A read as 12 digits, stored as EAN-13
  if (/^0\d{12}$/.test(key)) out.push(key.slice(1)); // and the reverse
  return out;
}

export function createIndex(rows) {
  const byKey = new Map();
  const articles = rows.map(([code, name, unit, barcodes]) => {
    const article = { code: String(code), name: String(name), unit: String(unit || ''), barcodes: (barcodes || []).map(String) };
    for (const key of [article.code, ...article.barcodes]) {
      const normal = normalizeCode(key);
      if (normal && !byKey.has(normal)) byKey.set(normal, article);
    }
    const name_ = fold(article.name);
    return { article, name: name_, hay: [name_, fold(article.code), ...article.barcodes.map(fold)].join(' ') };
  });

  function find(raw) {
    const key = normalizeCode(raw);
    if (!key) return null;
    for (const candidate of variants(key)) {
      const hit = byKey.get(candidate);
      if (hit) return hit;
    }
    return null;
  }

  function search(query, limit = 20) {
    const folded = fold(query);
    if (folded.replace(/ /g, '').length < 2) return [];
    const words = folded.split(' ');
    const hits = [];
    for (const item of articles) {
      if (!words.every((w) => item.hay.includes(w))) continue;
      const rank = item.name.startsWith(words[0]) ? 0 : (' ' + item.name).includes(' ' + words[0]) ? 1 : 2;
      hits.push({ rank, item });
    }
    hits.sort((a, b) => a.rank - b.rank || a.item.name.localeCompare(b.item.name));
    return hits.slice(0, limit).map((h) => h.item.article);
  }

  return { size: articles.length, find, search };
}
