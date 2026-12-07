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
  {
    url: 'https://www.alibaba.com/product-detail/Wireless-Smoke-Detector_1600123456789.html',
    file: 'alibaba.html',
    expect: {
      site: 'alibaba', designation: 'Wireless Smoke Detector 433MHz Fire Alarm Sensor for Home Security', reference: 'SD-433W', brand: 'OEM',
      price: { amount: 6.8, currency: 'USD', note: 'prix pour 2 - 99 pieces, commande min. 2 pieces' },
      image: 'https://s.alicdn.com/@sc04/kf/H5f2og.jpg', supplier: 'Shenzhen Secu Technology Co., Ltd.',
    },
  },
  {
    url: 'https://www.hikvision.com/fr/products/IP-Products/Network-Cameras/Pro-Series-EasyIP-/ds-2cd2143g2-i/',
    file: 'hikvision.html',
    expect: {
      site: 'hikvision', designation: 'Caméra réseau dôme fixe AcuSense 4 MP DS-2CD2143G2-I', reference: 'DS-2CD2143G2-I', brand: 'Hikvision',
      price: null, category: 'device', manufacturer: true,
      image: 'https://www.hikvision.com/content/dam/hikvision/products/DS-2CD2143G2-I.png',
      datasheet: 'https://www.hikvision.com/content/dam/hikvision/products/S000000001/Datasheet/UD24356B_Baseline_DS-2CD2143G2-I_Datasheet_V5.7.0_20230101.pdf',
      description: "Image haute qualité avec une résolution de 4 MP\nVision nocturne jusqu'à 30 m\nClassification humain / véhicule par apprentissage profond",
    },
  },
  {
    url: 'https://www.orbitadigital.com/fr/controle-d-acces/serrures/serrures-magnetiques/87878-cdvi-kcz3000-kit-de-montage-en-surface-pour-serrure-shearlock-cz3000.html',
    file: 'orbita.html',
    expect: {
      site: 'orbita', designation: 'Cdvi KCZ3000 Kit de montage en surface pour serrure Shearlock CZ3000', reference: 'KCZ3000', brand: 'Cdvi',
      price: { amount: 166.84, currency: 'EUR', tax: 'HT' }, supplier: 'Orbita Digital',
      image: 'https://www.orbitadigital.com/418337-product_main_2x/cdvi-kcz3000-kit-de-montage-en-surface-pour-serrure-shearlock-cz3000.jpg',
    },
  },
  {
    url: 'https://www.lomultimedia.com/produit/fer-a-repasser-a-vapeur-lightwave-lw-sir-311',
    file: 'lomultimedia.html',
    expect: {
      site: 'lomultimedia', designation: 'Fer à repasser à vapeur Lightwave LW-SIR-311', reference: 'LW-SIR-311', brand: 'Light Wave',
      price: { amount: 20000, currency: 'XOF' }, supplier: 'LO Multimedia', image: 'https://cdn.lomultimedia.com/products/lw-sir-311-1.webp',
    },
  },
  {
    url: 'https://shop.example.org/sirene',
    file: 'range.html',
    expect: { site: 'generic', designation: 'Sirène extérieure', price: { amount: 10, currency: 'USD' } },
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
    // Pour le prix, seules les clés attendues sont comparées
    const subset = (o, keys) => Object.fromEntries(keys.map((key) => [key, o?.[key]]));
    for (const [k, v] of Object.entries(c.expect)) assert.deepEqual(k === 'price' && v ? subset(got.price, Object.keys(v)) : got[k], v, `${c.file} › ${k}`);
    console.log(`✓ ${c.file}`);
  } catch (e) {
    failed++;
    console.error(`✗ ${e.message}\n  obtenu : ${JSON.stringify(got, null, 1)}`);
  }
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
