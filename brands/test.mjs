import assert from 'node:assert/strict';
import { validGtin, findLists, allowed, update } from './update.mjs';
const L = 'Water (Aqua), Glycerin, Butylene Glycol, Carbomer, Citric Acid, Phenoxyethanol, 1,2-Hexanediol, Xanthan Gum';
const page = x => `<script>"Water, Glycerin, Citric Acid, Oil, Mica, Silica"</script><p>Hydrates, soothes, calms, protects, smooths, and helps with your scalp oil</p>${x}`;
assert(validGtin('854173008420') && !validGtin('854173008421'));
assert.deepEqual(findLists(page(`<p>Full Ingredients</p><div>${L}</div>`)), [L]);
assert.deepEqual(findLists(page(`<p><strong>Ingredients:</strong> ${L}</p>`)), [L]);
assert(allowed('User-agent: *\nDisallow: /cart\nDisallow: /search', '/products/x'));
assert(!allowed('User-agent: *\nDisallow: /', '/products/x'));
assert(allowed('User-agent: Nutch\nDisallow: /', '/products/x'));
const two = page(`<div>${L}</div><div>${L}, Lecithin</div>`);
const site = { '/robots.txt': '', '/products.json?limit=250': JSON.stringify({ products: ['a', 'b', 'c'].map(h => ({ handle: h, title: 'Serum™ ' + h })).concat({ handle: 'k', title: 'Gift Set' }) }),
  '/products/a.js': '{"variants":[{"barcode":"854173008420"}]}', '/products/a': page(`<div>${L}</div>`), '/products/b.js': '{"variants":[{"barcode":"850050681021"}]}', '/products/b': two, '/products/c.js': '{"variants":[{"barcode":null}]}' };
const data = {};
console.log(await update([{ brand: 'X', store: 'https://x' }, { brand: 'Down', store: 'https://down' }], data, { wait: 0, read: async u => { const k = u.replace('https://x', ''); if (!(k in site)) throw new Error('404'); return site[k]; } }));
assert.deepEqual(Object.keys(data), ['854173008420']); assert.equal(data['854173008420'].name, 'X Serum a');
console.log('ok');
