// Vérifie extract.js sur des pages exemples, servies sous l'adresse du vrai site (Chromium via Playwright).
// Lancer : node tests/extract.check.mjs   (Playwright installé globalement ou dans le projet)
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(`${process.env.NODE_PATH || '/opt/node22/lib/node_modules'}/playwright`)); }

const dir = new URL('.', import.meta.url);
const extract = readFileSync(new URL('../extension/extract.js', dir), 'utf8');
const fixture = (name) => readFileSync(new URL(`fixtures/${name}`, dir), 'utf8');

const cases = [
  {
    url: 'https://www.amazon.fr/Ajax-MotionProtect/dp/B08XYZ1234/ref=sr_1_1',
    file: 'amazon-fr.html',
    expect: {
      site: 'amazon', designation: 'Ajax MotionProtect Détecteur de mouvement sans fil, blanc', reference: '38196.09.WH1',
      barcode: '4820246270172', brand: 'Ajax', price: { amount: 1049.9, currency: 'EUR' }, image: 'https://m.media-amazon.com/images/I/big.jpg',
    },
  },
  {
    url: 'https://www.amazon.com/dp/B0ABCDEFGH',
    file: 'amazon-com.html',
    expect: {
      site: 'amazon', designation: 'Hikvision DS-2CD2143G2-I 4MP Dome Camera', reference: 'DS-2CD2143G2-I', brand: 'Hikvision',
      price: { amount: 1129.99, currency: 'USD' }, image: 'https://m.media-amazon.com/b.jpg', asin: 'B0ABCDEFGH',
    },
  },
  {
    url: 'https://www.tevah.fr/centrales/123-centrale-lightsys.html',
    file: 'tevah.html',
    expect: {
      site: 'tevah', designation: 'Centrale LightSYS+ Risco', reference: 'RP432MPP', barcode: '7290101234567', brand: 'Risco',
      price: { amount: 419, currency: 'EUR', tax: 'HT' }, image: 'https://www.tevah.fr/img/p/1/2/12-large.jpg', description: 'Centrale hybride 32 zones',
    },
  },
  {
    url: 'https://boutique.example.com/cable-alarme',
    file: 'jsonld.html',
    expect: {
      site: 'generic', designation: 'Câble alarme 4x0,22', reference: 'C422-100', barcode: '3700000000001', brand: 'Nexans',
      price: { amount: 39.9, currency: 'EUR' }, image: 'https://boutique.example.com/img/cable.webp',
    },
  },
];

const browser = await chromium.launch();
let failed = 0;
for (const c of cases) {
  const page = await browser.newPage();
  await page.route('**/*', (route) => (route.request().resourceType() === 'document'
    ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: fixture(c.file) })
    : route.fulfill({ status: 204 })));
  await page.goto(c.url);
  const got = await page.evaluate(extract);
  try {
    for (const [k, v] of Object.entries(c.expect)) assert.deepEqual(k === 'price' ? { ...got.price } : got[k], v, `${c.file} › ${k}`);
    console.log(`✓ ${c.file}`);
  } catch (e) {
    failed++;
    console.error(`✗ ${e.message}\n  obtenu : ${JSON.stringify(got, null, 1)}`);
  }
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
