// Parcours de la popup avec une API Dash4 simulée et un faux objet `browser` (Chromium via Playwright) :
// connexion → lecture de la page (Tevah) → création de l'article, de la marque, du fournisseur, de l'image et du lien,
// puis mise à jour de l'article existant trouvé par sa référence (champs cochés, offre du fournisseur).
// Lancer : node tests/popup.check.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(`${process.env.NODE_PATH || '/opt/node22/lib/node_modules'}/playwright`)); }

const root = new URL('../extension/', import.meta.url);
const file = (p) => readFileSync(new URL(p, root));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const page = {
  site: 'tevah', url: 'https://www.tevah.fr/p/123.html', origin: 'https://www.tevah.fr', host: 'www.tevah.fr',
  designation: 'Centrale LightSYS+ Risco', reference: 'RP432MPP', barcode: '7290101234567', brand: 'Risco',
  price: { amount: 419, currency: 'EUR', tax: 'HT' }, image: 'https://img.test/cover.png', description: 'Centrale hybride', asin: '', selection: '',
};
const calls = [];
let existing = false; // second parcours : l'article est déjà dans le stock

const browser = await chromium.launch();
const ctx = await browser.newContext();
await ctx.addInitScript((extracted) => {
  const mem = { update: { current: '1.1.0', latest: { version: '9.9.9', signed: true, url: 'https://github.com/x/releases/download/v9.9.9/a.xpi', page: 'https://github.com/x' } } };
  const area = {
    get: async (k) => (typeof k === 'string' ? (k in mem ? { [k]: mem[k] } : {}) : { ...mem }),
    set: async (o) => Object.assign(mem, o),
    remove: async (k) => { delete mem[k]; },
  };
  window.browser = {
    storage: { local: area, session: area },
    permissions: { contains: async () => true, request: async () => true },
    tabs: { query: async () => [{ id: 7, url: extracted.url }] },
    scripting: { executeScript: async () => [{ result: extracted }] },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {} },
    runtime: { openOptionsPage() {}, getManifest: () => ({ version: '1.1.0' }) },
  };
}, page);
await ctx.route('**/*', async (route) => {
  const req = route.request();
  const url = new URL(req.url());
  if (url.host === 'ext.test') {
    const type = url.pathname.endsWith('.js') ? 'text/javascript' : url.pathname.endsWith('.css') ? 'text/css' : url.pathname.endsWith('.svg') ? 'image/svg+xml' : 'text/html';
    return route.fulfill({ contentType: type, body: file(url.pathname.slice(1)) });
  }
  if (url.host === 'img.test') return route.fulfill({ contentType: 'image/png', body: PNG, headers: { 'Access-Control-Allow-Origin': '*' } });
  if (url.host === 'api.dash4.yonkou.info') {
    const path = url.pathname.replace('/api/v1/', '');
    const body = req.postData();
    calls.push({ method: req.method(), path, search: url.search, body, auth: req.headers().authorization });
    const json = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data), headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } });
    if (req.method() === 'OPTIONS') return json({});
    if (path === 'auth/login') return json({ token: 'T0K', expires_at: '2099-01-01T00:00:00Z', user: { full_name: 'Awa Ndiaye', email: 'awa@x.sn', permissions: ['stock.view', 'stock.create', 'stock.update', 'costs.view'] } });
    if (path === 'brands' && req.method() === 'GET') return json({ data: [{ id: 1, name: 'Ajax' }] });
    if (path === 'brands') return json({ data: { id: 2, name: 'Risco' } }, 201);
    if (path === 'providers' && req.method() === 'GET') return json({ data: [{ id: 5, name: 'TEVAH Systèmes' }] });
    if (path === 'articles/import-costs') return json({ data: { rates: { EUR: 655.957, USD: 600 }, tax_rate: 20, shipping: 10000 } });
    if (path === 'articles' && req.method() === 'GET') {
      return json({ data: existing ? [{ id: 50, designation: 'Centrale Risco (ancienne fiche)', reference: 'RP432MPP', barcode: null, quantity: 3 }] : [] });
    }
    if (path === 'articles/50' && req.method() === 'GET') {
      return json({ data: { id: 50, designation: 'Centrale Risco (ancienne fiche)', reference: 'RP432MPP', barcode: null, brand: { id: 1, name: 'Ajax' }, category: { value: 'central', label: 'Centrale' }, unit: 'u', description: null, image_url: 'https://img.test/old.png', provider_id: 5 } });
    }
    if (path === 'articles/50/providers') return json({ data: [{ id: 70, article_id: 50, provider_id: 5, is_preferred: true, unit_cost: 300000 }] });
    if (path === 'articles/50/links') return json({ data: [{ id: 3, url: 'https://www.tevah.fr/p/123.html' }] });
    if (path === 'articles/50' && req.method() === 'PATCH') return json({ data: { id: 50 } });
    if (path === 'article-providers/70' || path === 'article-providers/71') return json({ data: { id: 70 } });
    if (path === 'articles/42/providers') return json({ data: [{ id: 71, article_id: 42, provider_id: 5, is_preferred: true }] });
    if (path === 'articles') return json({ data: { id: 42, designation: JSON.parse(body).designation } }, 201);
    if (path === 'articles/42/image') return json({ data: { id: 42 } });
    if (path === 'articles/42/links') return json({ data: { id: 9 } }, 201);
    return json({ message: 'inconnu' }, 404);
  }
  return route.abort();
});

const p = await ctx.newPage();
p.on('pageerror', (e) => { console.error('Erreur JS :', e.message); process.exitCode = 1; });
await p.goto('https://ext.test/popup.html');
await p.fill('#login [name=email]', 'awa@x.sn');
await p.fill('#login [name=password]', 'secret');
await p.click('#login button[type=submit]');
await p.waitForSelector('#article:not([hidden])');
assert.equal(await p.isVisible('#update'), true, 'bandeau de mise à jour');
assert.match(await p.textContent('#updateText'), /Version 9\.9\.9 disponible\./);
await p.waitForFunction(() => document.querySelector('#costHint').textContent.includes('F CFA'));

assert.equal(await p.inputValue('[name=designation]'), 'Centrale LightSYS+ Risco');
assert.equal(await p.inputValue('[name=reference]'), 'RP432MPP');
assert.equal(await p.inputValue('[name=provider]'), 'TEVAH Systèmes', 'fournisseur existant retrouvé');
assert.equal(await p.inputValue('[name=price]'), '419');
assert.equal(await p.inputValue('[name=currency]'), 'EUR');
assert.match(await p.textContent('[data-hint=brand]'), /sera créé/);
// 419 × 655,957 × 1,2 + 10 000 = 339 815,2
assert.match(await p.textContent('#costHint'), /339\s815 F CFA/);

await p.selectOption('[name=category]', 'central');
await p.click('#create');
await p.waitForSelector('#done:not([hidden])');

const create = calls.find((c) => c.method === 'POST' && c.path === 'articles');
const sent = JSON.parse(create.body);
assert.equal(create.auth, 'Bearer T0K');
assert.deepEqual(
  { designation: sent.designation, reference: sent.reference, barcode: sent.barcode, category: sent.category, brand_id: sent.brand_id, provider_id: sent.provider_id, foreign_price: sent.foreign_price, foreign_currency: sent.foreign_currency },
  { designation: 'Centrale LightSYS+ Risco', reference: 'RP432MPP', barcode: '7290101234567', category: 'central', brand_id: 2, provider_id: 5, foreign_price: 419, foreign_currency: 'EUR' },
);
assert.ok(calls.some((c) => c.method === 'POST' && c.path === 'brands' && JSON.parse(c.body).name === 'Risco'), 'marque créée');
assert.ok(calls.some((c) => c.method === 'POST' && c.path === 'articles/42/image'), 'image envoyée');
const link = calls.find((c) => c.path === 'articles/42/links');
assert.equal(JSON.parse(link.body).url, page.url);
assert.equal(await p.getAttribute('#open', 'href'), 'https://dash4.yonkou.info/stock/articles/42');
console.log('✓ popup : connexion, lecture, création (article, marque, image, lien)');
console.log(`  ${(await p.textContent('#doneNotes')).replace(/\s+/g, ' ').trim()}`);
const created = calls.find((c) => c.method === 'PATCH' && c.path === 'article-providers/71');
assert.equal(JSON.parse(created.body).url, page.url, "lien de la page sur l'offre du fournisseur créée avec l'article");

// --- Mise à jour d'un article existant -----------------------------------------------------------
existing = true;
calls.length = 0;
await p.click('#again');
await p.waitForSelector('#duplicates:not([hidden]) button');
await p.click('#duplicates button');
await p.waitForSelector('#targetBox:not([hidden])');
assert.equal(await p.textContent('#create'), "Mettre à jour l'article");
const changes = await p.$$eval('#changes label', (labels) => labels.map((l) => [l.textContent.replace(/\s+/g, ' ').trim(), l.querySelector('input').checked]));
assert.deepEqual(changes, [
  ['Désignation : Centrale Risco (ancienne fiche) → Centrale LightSYS+ Risco', false],
  ['Code-barres : (vide) → 7290101234567', true],
  ['Marque : Ajax → Risco', false],
  ['Description : (vide) → Centrale hybride', true],
], 'changements proposés : cochés seulement là où la fiche est vide');
assert.match(await p.textContent('#offerLabel'), /Mettre à jour l'offre de TEVAH Systèmes \(prix, référence et lien\) — fournisseur principal/);
assert.equal(await p.isChecked('[name=withImage]'), false, "l'article a déjà une image");
assert.equal(await p.isChecked('[name=withLink]'), false, 'lien déjà présent');
await p.check('[name=change_designation]');
await p.uncheck('[name=change_description]');
await p.click('#create');
await p.waitForSelector('#done:not([hidden])');

const patch = calls.find((c) => c.method === 'PATCH' && c.path === 'articles/50');
assert.deepEqual(JSON.parse(patch.body), { designation: 'Centrale LightSYS+ Risco', barcode: '7290101234567' });
const offerPatch = JSON.parse(calls.find((c) => c.path === 'article-providers/70').body);
assert.deepEqual(offerPatch, { provider_reference: 'RP432MPP', url: page.url, foreign_price: 419, foreign_currency: 'EUR', is_active: true });
assert.ok(!calls.some((c) => c.path === 'articles/50/image' || (c.method === 'POST' && c.path === 'articles/50/links')), 'ni image ni lien en double');
assert.equal(await p.textContent('#doneTitle'), 'Article mis à jour');
console.log('✓ popup : mise à jour d\'un article existant (champs cochés, offre du fournisseur)');
console.log(`  ${(await p.textContent('#doneNotes')).replace(/\s+/g, ' ').trim()}`);

await browser.close();
