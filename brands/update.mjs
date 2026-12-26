/*
  Fills app/data/brands.json from brands' own online stores (Shopify).
  For each product: the barcode the brand publishes, matched to the full ingredient list on the same product page.
  To add a brand, add a line to brands/stores.json. Run by .github/workflows/brands.yml every week.
  A product is skipped, never guessed, when it has no valid barcode, is a set, or its page shows more than one list.
*/
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const UA = 'IckCheckBot/1.0 (+https://ickcheck.ai)', MAX = 150;
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function validGtin(c) {
  if (!/^(\d{8}|\d{12,14})$/.test(c)) return false;
  let sum = 0; for (let i = c.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += w * +c[i];
  return (10 - sum % 10) % 10 === +c[c.length - 1];
}
const ENT = { amp: '&', nbsp: ' ', quot: '"', apos: "'", lt: '<', gt: '>', reg: '®', trade: '™', eacute: 'é' };
const decode = s => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
const INCI = /\b(aqua|water|glycerin|glycol|extract|sodium|potassium|phenoxyethanol|tocopher\w+|acid|oil|butter|carbomer|gum|oxide|silica|dimethicone|ethylhexylglycerin|alcohol|citrate|benzoate|sorbate|propanediol|parfum|fragrance|triglyceride|squalane|mica|wax|juice)\b/i;

/* Every ingredient-list-looking block of text on a page, without repeats. */
export function findLists(html) {
  const text = decode(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, '\n')
    .replace(/\s+/g, ' ').replace(/<\/?(span|a|b|strong|em|i|u|sup|sub|font|meta|small)\b[^>]*>/gi, '').replace(/<[^>]+>/g, '\n'));
  const found = new Map();
  for (let line of text.split('\n')) {
    line = line.replace(/\s+/g, ' ').trim().replace(/^.{0,60}?ingredients?\s*(\([^)]*\))?\s*:\s*/i, '');
    const parts = line.split(/,(?!\d)/).map(x => x.trim()).filter(Boolean);
    if (parts.length < 6 || line.length > 4000) continue;
    if (parts.filter(x => x.length <= 70).length / parts.length < 0.9) continue;
    if (parts.filter(x => INCI.test(x)).length < Math.max(3, parts.length * 0.25)) continue;
    if (/\b(you|your|our|we|with|helps?|free from|formulated|without)\b/i.test(line)) continue;
    found.set(line.toLowerCase().replace(/[^a-z0-9]/g, ''), line);
  }
  return [...found.values()];
}
export const isSet = t => /\b(set|kit|bundle|system|duo|trio|routine|pack|gift|sampler?|collection)\b/i.test(t);

/* Obeys the store's robots.txt rules for all robots. */
export function allowed(robots, path) {
  let on = false, last = '';
  for (const raw of robots.split('\n')) {
    const m = raw.replace(/#.*/, '').trim().match(/^(user-agent|disallow)\s*:\s*(.*)$/i); if (!m) continue;
    const k = m[1].toLowerCase();
    if (k === 'user-agent') { if (last !== 'user-agent') on = false; if (m[2].trim() === '*') on = true; }
    else if (on && m[2].trim() && new RegExp('^' + m[2].trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')).test(path)) return false;
    last = k;
  }
  return true;
}
async function get(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(r.status + ' ' + url);
  return r.text();
}
export async function update(stores, data, { read = get, wait = 1000, today = new Date().toISOString().slice(0, 10) } = {}) {
  const report = [];
  for (const { brand, store } of stores) {
    let saved = 0, skipped = 0, failed = 0;
    try {
      const robots = await read(store + '/robots.txt');
      if (!allowed(robots, '/products.json') || !allowed(robots, '/products/x')) { report.push(brand + ': store asks robots to stay out, skipped'); continue; }
      const { products } = JSON.parse(await read(store + '/products.json?limit=250'));
      for (const p of products.filter(p => !isSet(p.title)).slice(0, MAX)) {
        try {
          const url = store + '/products/' + p.handle;
          await wait_(wait); const js = JSON.parse(await read(url + '.js'));
          const codes = [...new Set(js.variants.map(v => String(v.barcode || '').replace(/\D/g, '')).filter(validGtin))];
          if (!codes.length) { skipped++; continue; }
          await wait_(wait); const lists = findLists(await read(url));
          if (lists.length !== 1) { skipped++; continue; }
          const title = decode(p.title).replace(/[™®]/g, '').replace(/\s+/g, ' ').trim();
          const name = title.toLowerCase().startsWith(brand.toLowerCase()) ? title : brand + ' ' + title;
          for (const c of codes) data[c] = { name: name.slice(0, 80), ingredients: lists[0], brand, url, checked: today };
          saved++;
        } catch (e) { failed++; }
      }
      report.push(`${brand}: ${saved} products saved, ${skipped} skipped (no barcode or no single list), ${failed} failed`);
    } catch (e) { report.push(brand + ': store could not be read (' + e.message + '), older entries kept'); }
  }
  return report;
}
const wait_ = sleep;
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const at = p => new URL(p, import.meta.url);
  const data = JSON.parse(await readFile(at('../app/data/brands.json'), 'utf8'));
  const report = await update(JSON.parse(await readFile(at('./stores.json'), 'utf8')), data);
  const keys = Object.keys(data).sort();
  await writeFile(at('../app/data/brands.json'), '{\n' + keys.map(k => JSON.stringify(k) + ': ' + JSON.stringify(data[k])).join(',\n') + '\n}\n');
  console.log(report.join('\n') + '\nTotal barcodes: ' + keys.length);
}
