/*
 * Injecté dans l'onglet actif au clic sur l'extension (browser.scripting.executeScript).
 * Renvoie ce que la page dit du produit : désignation, référence, code-barres, marque, prix, image, description.
 * Ordre : règles propres au site (Amazon, Tevah), puis données structurées (JSON-LD, microdonnées, balises meta),
 * puis libellés lisibles (« Réf. : », « Référence fabricant », « Prix HT »…).
 * La dernière expression du fichier est la valeur renvoyée à la popup.
 */
(() => {
  const clean = (s) => (s == null ? '' : String(s)).replace(/[\s  ‎‏]+/g, ' ').trim();
  const text = (el) => (el ? clean(el.textContent) : '');
  const $ = (sel, root = document) => {
    try { return root.querySelector(sel); } catch { return null; }
  };
  const $$ = (sel, root = document) => {
    try { return Array.from(root.querySelectorAll(sel)); } catch { return []; }
  };
  const first = (...values) => values.map(clean).find((v) => v !== '') || '';
  const meta = (name) => {
    const el = $(`meta[property="${name}"]`) || $(`meta[name="${name}"]`) || $(`meta[itemprop="${name}"]`);
    return el ? clean(el.getAttribute('content')) : '';
  };
  const absUrl = (u) => {
    if (!u) return '';
    try { return new URL(u, location.href).href; } catch { return ''; }
  };

  // --- Prix -------------------------------------------------------------------------------------
  const CURRENCY_SYMBOLS = [
    [/€|\bEUR\b|\beuros?\b/i, 'EUR'],
    [/US\s?\$|\bUSD\b/i, 'USD'],
    [/£|\bGBP\b/i, 'GBP'],
    [/CA\s?\$|\bCAD\b/i, 'CAD'],
    [/\bF\s?CFA\b|\bFCFA\b|\bXOF\b/i, 'XOF'],
    [/\bCHF\b/i, 'CHF'],
    [/\$/, 'USD'],
  ];
  function currencyOf(s) {
    for (const [re, code] of CURRENCY_SYMBOLS) if (re.test(s)) return code;
    return '';
  }
  /** « 1 234,56 € », « $1,234.56 », « 12.99 », « 1.234,00 EUR HT » → 1234.56 */
  function parseAmount(raw) {
    if (raw == null) return null;
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
    // Valeur « machine » (balises meta, JSON-LD) : « 166.842 » est un nombre décimal, pas 166 842
    if (/^\d+\.\d+$/.test(String(raw).trim())) { const n = parseFloat(raw); return n > 0 ? Math.round(n * 100) / 100 : null; }
    let s = clean(raw).replace(/[^\d.,'\s]/g, ' ').trim();
    // Premier nombre seulement : « 10.00 - 15.00 » (fourchette) → 10.00 ; les milliers sont groupés par 3 chiffres
    const m = s.match(/\d{1,3}(?:[\s'.,]\d{3})+(?:[.,]\d{1,2})?(?!\d)|\d+(?:[.,]\d+)?/);
    if (!m) return null;
    s = m[0].replace(/[\s']/g, '');
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma > -1 && lastDot > -1) {
      // Le dernier séparateur est celui des décimales
      s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    } else if (lastComma > -1) {
      const decimals = s.length - lastComma - 1;
      s = decimals === 3 && s.indexOf(',') === lastComma && s.length > 4 ? s.replace(',', '') : s.replace(/,/g, '.');
      if ((s.match(/\./g) || []).length > 1) s = s.replace(/\.(?=.*\.)/g, '');
    } else if (lastDot > -1) {
      const decimals = s.length - lastDot - 1;
      if ((s.match(/\./g) || []).length > 1 || (decimals === 3 && s.length > 4)) s = s.replace(/\./g, '');
    }
    const n = parseFloat(s);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
  }
  function priceFrom(raw, currencyHint = '') {
    const amount = parseAmount(raw);
    if (amount == null) return null;
    return { amount, currency: currencyOf(String(raw)) || currencyHint || '' };
  }
  const PRICE_RE = /(?:€|(?:US|CA|AU)?\s?\$|£|EUR|USD|CHF|CFA)\s?\d[\d\s.,  ]*|\d[\d\s.,  ]*\s?(?:€|\$|£|EUR|USD|CHF|F\s?CFA|FCFA)/i;

  // --- Données structurées ---------------------------------------------------------------------
  function jsonLdProducts() {
    const out = [];
    const visit = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(visit);
      const type = [].concat(node['@type'] || []).map(String);
      if (type.some((t) => /^(Product|IndividualProduct|ProductModel)$/i.test(t))) out.push(node);
      if (node['@graph']) visit(node['@graph']);
      if (node.mainEntity) visit(node.mainEntity);
      if (Array.isArray(node.hasVariant)) node.hasVariant.forEach(visit);
    };
    for (const script of $$('script[type="application/ld+json"]')) {
      try { visit(JSON.parse(script.textContent)); } catch { /* JSON-LD mal formé : ignoré */ }
    }
    return out;
  }
  function fromJsonLd() {
    const p = jsonLdProducts()[0];
    if (!p) return {};
    const offers = [].concat(p.offers || []).flatMap((o) => (o && o.offers ? [].concat(o.offers) : [o])).filter(Boolean);
    const offer = offers.find((o) => o.price != null || o.lowPrice != null || (o.priceSpecification && o.priceSpecification.price != null)) || {};
    const spec = [].concat(offer.priceSpecification || [])[0] || {};
    const rawPrice = offer.price ?? offer.lowPrice ?? spec.price;
    const currency = clean(offer.priceCurrency || spec.priceCurrency).toUpperCase();
    const brand = typeof p.brand === 'string' ? p.brand : p.brand && (p.brand.name || (Array.isArray(p.brand) && p.brand[0] && p.brand[0].name));
    const image = [].concat(p.image || [])[0];
    return {
      designation: clean(p.name),
      reference: first(p.mpn, p.sku, p.productID, p.model && (p.model.name || p.model)),
      barcode: first(p.gtin13, p.gtin, p.gtin12, p.gtin14, p.gtin8, p.ean),
      brand: clean(brand),
      price: rawPrice != null ? { amount: parseAmount(rawPrice), currency } : null,
      image: absUrl(typeof image === 'string' ? image : image && (image.url || image.contentUrl)),
      description: clean(p.description).slice(0, 2000),
    };
  }
  function fromMicrodata() {
    const scope = $('[itemtype*="schema.org/Product"]');
    if (!scope) return {};
    const prop = (name) => {
      const el = $(`[itemprop="${name}"]`, scope);
      if (!el) return '';
      return clean(el.getAttribute('content') || el.getAttribute('value') || el.getAttribute('src') || el.getAttribute('href') || el.textContent);
    };
    const brandEl = $('[itemprop="brand"]', scope);
    const brand = brandEl ? clean(($('[itemprop="name"]', brandEl) || brandEl).getAttribute('content') || text($('[itemprop="name"]', brandEl) || brandEl)) : '';
    const rawPrice = prop('price');
    return {
      designation: prop('name'),
      reference: first(prop('mpn'), prop('sku'), prop('productID')),
      barcode: first(prop('gtin13'), prop('gtin'), prop('gtin12'), prop('gtin8')),
      brand,
      price: rawPrice ? { amount: parseAmount(rawPrice), currency: prop('priceCurrency').toUpperCase() } : null,
      image: absUrl(prop('image')),
      description: prop('description').slice(0, 2000),
    };
  }
  function fromMeta() {
    const amount = first(meta('product:price:amount'), meta('og:price:amount'), meta('product:sale_price:amount'));
    const pretax = meta('product:pretax_price:amount'); // PrestaShop : prix hors taxes
    const currency = first(meta('product:pretax_price:currency'), meta('product:price:currency'), meta('og:price:currency')).toUpperCase();
    return {
      designation: first(meta('og:title'), meta('twitter:title')),
      reference: first(meta('product:retailer_item_id'), meta('product:mfr_part_no')),
      barcode: first(meta('product:ean'), meta('product:gtin')),
      brand: meta('product:brand') || meta('og:brand'),
      price: pretax && parseAmount(pretax)
        ? { amount: parseAmount(pretax), currency, tax: 'HT', note: amount && amount !== pretax ? `HT (TTC affiché ${String(parseAmount(amount)).replace('.', ',')})` : '' }
        : amount ? { amount: parseAmount(amount), currency } : null,
      image: absUrl(first(meta('og:image:secure_url'), meta('og:image'), meta('twitter:image'))),
      description: first(meta('og:description'), meta('description')).slice(0, 2000),
    };
  }

  // --- Libellés lisibles ------------------------------------------------------------------------
  /** Paires libellé → valeur : tableaux (th/td, td/td), listes de définition, « Libellé : valeur ». */
  function labelPairs(root = document.body) {
    const pairs = [];
    for (const tr of $$('tr', root)) {
      const cells = $$(':scope > th, :scope > td', tr);
      if (cells.length >= 2) pairs.push([text(cells[0]), text(cells[1])]);
    }
    for (const dt of $$('dt', root)) {
      const dd = dt.nextElementSibling;
      if (dd && dd.tagName === 'DD') pairs.push([text(dt), text(dd)]);
    }
    for (const li of $$('li, p, span, div', root)) {
      if (li.children.length > 4) continue;
      const t = text(li);
      if (t.length > 120) continue;
      const m = t.match(/^([^:：]{2,45})\s*[:：]\s*(.{1,80})$/);
      if (m && !/[:：]/.test(m[2])) pairs.push([m[1], m[2]]); // « Marque: Cdvi SKU: X » (bloc parent) ignoré
    }
    return pairs.map(([k, v]) => [k.replace(/[‎‏‎:：]/g, '').trim(), v.replace(/^[‎‏‎:：\s]+/, '').trim()]);
  }
  function findLabeled(pairs, patterns, valueRe = null) {
    for (const re of patterns) {
      for (const [k, v] of pairs) {
        if (re.test(k) && v && v.length <= 80 && (!valueRe || valueRe.test(v))) return v;
      }
    }
    return '';
  }
  const REF_LABELS = [
    /^r[ée]f[ée]rence\s+(fabricant|constructeur|du\s+fabricant)$/i,
    /^(num[ée]ro\s+(de\s+)?pi[eè]ce|part\s*number|mpn)$/i,
    /^(num[ée]ro\s+(du|de)\s+mod[eè]le(\s+de\s+l'article)?|item\s+model\s+number|model\s*(number|no\.?)|mod[eè]le)$/i,
    /^r[ée]f(\.|[ée]rence)?(\s+(produit|article|fournisseur))?$/i,
    /^(code\s+(article|produit)|sku)$/i,
  ];
  const BARCODE_LABELS = [/^(ean|ean\s*13|gtin|code[-\s]?barres?|upc)$/i];
  const BRAND_LABELS = [/^(marque|brand|fabricant|manufacturer|constructeur|brand\s+name|nom\s+de\s+(la\s+)?marque)$/i];
  const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9\-_./+ ]{1,39}$/;

  /** Prix lu à côté d'un libellé (« Prix HT », « HT »…) : préféré au TTC pour un coût d'achat. */
  function labeledPrice(labelRe, root = document.body) {
    const candidates = $$('*', root).filter((el) => {
      if (el.children.length > 3) return false;
      const t = text(el);
      return t.length < 60 && PRICE_RE.test(t) && labelRe.test(t + ' ' + text(el.nextElementSibling) + ' ' + text(el.parentElement).slice(0, 80));
    });
    for (const el of candidates) {
      const m = text(el).match(PRICE_RE);
      const p = m && priceFrom(m[0]);
      if (p) return p;
    }
    return null;
  }
  function visiblePrice(root = document.body) {
    const sels = ['[class*="price" i] [class*="amount" i]', '.price', '[class*="product-price" i]', '[class*="price" i]', '[id*="price" i]'];
    for (const sel of sels) {
      for (const el of $$(sel, root).slice(0, 30)) {
        const t = text(el);
        if (t.length > 60) continue;
        const m = t.match(PRICE_RE);
        const p = m && priceFrom(m[0]);
        if (p) return p;
      }
    }
    return null;
  }

  // --- Amazon -----------------------------------------------------------------------------------
  const AMAZON_CURRENCY = { 'amazon.com': 'USD', 'amazon.fr': 'EUR', 'amazon.de': 'EUR', 'amazon.it': 'EUR', 'amazon.es': 'EUR', 'amazon.nl': 'EUR', 'amazon.be': 'EUR', 'amazon.co.uk': 'GBP', 'amazon.ca': 'CAD', 'amazon.ae': 'AED' };
  function amazon() {
    const host = location.hostname.replace(/^(www|smile)\./, '');
    const currencyHint = AMAZON_CURRENCY[host] || '';
    const asin = first(
      ($('input#ASIN') || {}).value,
      ($('[data-asin]:not([data-asin=""])#averageCustomerReviews') || { dataset: {} }).dataset.asin,
      (location.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})/i) || [])[1],
    );
    const tables = $$('#productDetails_techSpec_section_1, #productDetails_detailBullets_sections1, #productDetails_db_sections, #detailBullets_feature_div, #prodDetails, #poExpander, #productOverview_feature_div, #tech');
    const pairs = tables.flatMap((t) => labelPairs(t));
    const byline = text($('#bylineInfo'));
    const bylineBrand = clean(byline
      .replace(/^(Visiter|Visitez|Visit)\s+(la\s+boutique|the)\s+/i, '')
      .replace(/\s+(Store|Boutique)$/i, '')
      .replace(/^(Marque|Brand)\s*:\s*/i, ''));
    const priceEl = $('#corePrice_feature_div .a-price .a-offscreen')
      || $('#corePriceDisplay_desktop_feature_div .a-price .a-offscreen')
      || $('#apex_desktop .a-price .a-offscreen')
      || $('#apex_offerDisplay_desktop .a-price .a-offscreen')
      || $('#price_inside_buybox')
      || $('#priceblock_ourprice, #priceblock_dealprice, #priceblock_saleprice')
      || $('#tp_price_block_total_price_ww .a-offscreen')
      || $('.a-price .a-offscreen');
    let price = priceEl ? priceFrom(text(priceEl), currencyHint) : null;
    if (!price) {
      const whole = text($('#corePrice_feature_div .a-price-whole, .a-price .a-price-whole')).replace(/[.,]$/, '');
      const fraction = text($('#corePrice_feature_div .a-price-fraction, .a-price .a-price-fraction'));
      if (whole) price = priceFrom(`${whole}.${fraction || '00'}`, currencyHint);
    }
    if (price && !price.currency) price.currency = currencyHint;

    const img = $('#landingImage') || $('#imgBlkFront') || $('#main-image') || $('#imgTagWrapperId img');
    let image = '';
    if (img) {
      image = img.getAttribute('data-old-hires') || '';
      if (!image) {
        try {
          const dyn = JSON.parse(img.getAttribute('data-a-dynamic-image') || '{}');
          image = Object.entries(dyn).sort((a, b) => (b[1][0] * b[1][1]) - (a[1][0] * a[1][1]))[0]?.[0] || '';
        } catch { /* ignoré */ }
      }
      image = image || img.getAttribute('src') || '';
    }
    const bullets = $$('#feature-bullets li span.a-list-item, #feature-bullets li').map(text).filter(Boolean);
    return {
      designation: text($('#productTitle')) || text($('#title')),
      reference: findLabeled(pairs, REF_LABELS, CODE_RE),
      barcode: findLabeled(pairs, BARCODE_LABELS, /^\d{8,14}(\s|$)/).split(/\s+/)[0],
      brand: findLabeled(pairs, BRAND_LABELS) || bylineBrand,
      price,
      image: absUrl(image),
      description: Array.from(new Set(bullets)).join('\n').slice(0, 2000),
      extra: { asin },
    };
  }

  // --- Tevah (distributeur sécurité, prix HT pour les comptes pros) ------------------------------
  function tevahImage() {
    const el = $('.product-cover img, [itemprop="image"], .woocommerce-product-gallery img, .product-image img, #product-image img, .product-media img');
    if (!el) return '';
    return absUrl(el.getAttribute('data-image-large-src') || el.getAttribute('data-zoom-image') || el.getAttribute('data-src') || el.getAttribute('content') || el.getAttribute('src'));
  }
  function tevah() {
    const main = $('main') || $('#content') || $('#main') || document.body;
    const pairs = labelPairs(main);
    const title = $('h1[itemprop="name"]') || $('.product-name h1, .page-title, .product_title, h1.product-title, h1');
    const ht = labeledPrice(/\bH\.?\s?T\.?\b|hors\s+taxes?/i, main);
    return {
      designation: text(title),
      reference: findLabeled(pairs, REF_LABELS, CODE_RE) || clean((text($('[class*="reference" i], [class*="sku" i], [itemprop="sku"]')).match(/(?:R[ée]f[^:]*:\s*)?([A-Za-z0-9][A-Za-z0-9\-_./+]{2,39})\s*$/) || [])[1]),
      barcode: findLabeled(pairs, BARCODE_LABELS, /^\d{8,14}$/),
      brand: findLabeled(pairs, BRAND_LABELS) || clean(($('[class*="manufacturer" i] img, [class*="brand" i] img') || { alt: '' }).alt),
      price: ht ? { ...ht, currency: ht.currency || 'EUR', tax: 'HT' } : null,
      image: tevahImage(),
      description: text($('.product-description-short, [itemprop="description"], .short-description, .product-information .rte')).slice(0, 2000),
    };
  }

  // --- Alibaba (prix par paliers de quantité, en dollars par défaut ; vendeur = fournisseur) ------------
  /** Paires « libellé / valeur » rangées dans deux blocs voisins (attributs clés d'Alibaba). */
  function divPairs(root) {
    const pairs = [];
    for (const el of $$('[class*="attribute" i] [class*="item" i], [class*="attr" i] li, [class*="property" i] [class*="item" i]', root)) {
      const kids = Array.from(el.children);
      if (kids.length === 2 && text(kids[0]).length <= 45) pairs.push([text(kids[0]), text(kids[1])]);
    }
    return pairs.map(([k, v]) => [k.replace(/[:：]/g, '').trim(), v]);
  }
  function alibaba() {
    const pairs = [...divPairs(document.body), ...labelPairs(document.body)];
    // Paliers : « 2 - 99 pieces  US$12.50 », « >= 500 pieces  $9.80 » ; le premier (plus petite quantité) sert de coût
    const tiers = [];
    for (const item of $$('[class*="price-item" i], [class*="ladder-price" i] > div, [class*="price-list" i] > div')) {
      const t = text(item);
      const m = t.match(PRICE_RE);
      const p = m && priceFrom(m[0], 'USD');
      if (p) tiers.push({ ...p, label: clean(t.replace(m[0], '')).slice(0, 40) });
    }
    let price = tiers[0] || null;
    if (!price) {
      const el = $$('[class*="price" i]').find((e) => e.children.length <= 4 && PRICE_RE.test(text(e)) && text(e).length < 60);
      const m = el && text(el).match(PRICE_RE);
      price = m ? priceFrom(m[0], 'USD') : null;
    }
    const moq = (document.body.innerText.match(/(?:Min\.?\s*order|Minimum order quantity|Commande\s+min(?:imum|\.)?)\s*[:：]?\s*([\d\s.,]+\s*[A-Za-zéè()]+)/i) || [])[1];
    if (price) {
      price.note = [tiers.length > 1 && tiers[0].label ? `prix pour ${tiers[0].label}` : '', moq ? `commande min. ${clean(moq)}` : '']
        .filter(Boolean).join(', ');
    }
    const supplierEl = $('[class*="company-name" i] a, a[class*="company-name" i], [class*="company-name" i], [class*="supplier-name" i] a, [class*="supplier-name" i]');
    const imgEl = $('[class*="main-image" i] img, [class*="detail-gallery" i] img, [class*="image-view" i] img, [class*="gallery" i] img');
    const keyAttrs = pairs.filter(([k, v]) => k && v && k.length <= 45 && v.length <= 80).slice(0, 12).map(([k, v]) => `${k} : ${v}`);
    return {
      designation: text($('[class*="product-title" i] h1, h1[class*="title" i], h1')),
      reference: findLabeled(pairs, REF_LABELS, CODE_RE),
      barcode: findLabeled(pairs, BARCODE_LABELS, /^\d{8,14}$/),
      brand: findLabeled(pairs, BRAND_LABELS),
      price,
      image: imgEl ? absUrl(imgEl.getAttribute('data-src') || imgEl.getAttribute('src')).replace(/_\d+x\d+(q\d+)?\.(jpg|png|webp)(_\.webp)?$/i, '') : '',
      description: Array.from(new Set(keyAttrs)).join('\n'),
      supplier: text(supplierEl).slice(0, 255),
    };
  }

  // --- Hikvision (site du fabricant, toutes langues : /fr/, /en/…) : pas de prix -------------------------
  function hikvision() {
    // Le modèle est aussi le dernier segment de l'adresse : …/ds-2cd2143g2-i/
    const slug = (location.pathname.match(/\/([a-z0-9]+(?:-[a-z0-9]+)+)\/?$/i) || [])[1] || '';
    const modelFromUrl = /^(ds|ids|ax|av|ae|ptz)-/i.test(slug) ? slug.toUpperCase() : '';
    const titleEl = $('[class*="prod-title" i], [class*="product-title" i], [class*="product-name" i] h1, h1');
    const title = text(titleEl);
    const modelRe = /\b((?:I?DS|AX|AE|AV)-[A-Z0-9][A-Z0-9\-/()]{3,40})\b/i;
    const model = (title.match(modelRe) || [])[1] || modelFromUrl
      || (text($('[class*="model" i]')).match(modelRe) || [])[1] || '';
    // Sous-titre : « Caméra réseau dôme fixe AcuSense 4 MP »
    const subtitle = text($('[class*="sub-title" i], [class*="subtitle" i], [class*="prod-desc" i], [class*="product-desc" i], h1 + p, h1 + h2, h1 + div'));
    const designation = subtitle && subtitle.length < 150 && !subtitle.includes(model)
      ? `${subtitle} ${model}`.trim()
      : title;
    const features = $$('[class*="feature" i] li, [class*="highlight" i] li, [class*="key-point" i] li, [class*="prod-intro" i] li')
      .map(text).filter((t) => t && t.length < 200);
    // Fiche technique (PDF)
    const datasheet = $$('a[href]').find((a) => /datasheet|fiche\s*technique|data\s*sheet|spec(ification)?s?\s*sheet/i.test(text(a) + ' ' + a.getAttribute('href'))
      && /\.pdf(\?|$)|download/i.test(a.getAttribute('href')));
    const imgEl = $('[class*="product-image" i] img, [class*="prod-img" i] img, [class*="swiper" i] img, [class*="gallery" i] img, [class*="banner" i] img');
    // Catégorie Dash4 proposée d'après la gamme
    const path = location.pathname + ' ' + title;
    const category = /nvr|dvr|recorder|enregistreur|control-?panel|centrale|hub|ax-?pro.*hub|video-intercom.*(master|indoor-station)/i.test(path) ? 'central'
      : /cable|câble/i.test(path) ? 'cable'
        : /accessor|bracket|support|mount|power-?supply|alimentation/i.test(path) ? 'accessory' : 'device';
    return {
      designation,
      reference: model,
      barcode: '',
      brand: 'Hikvision',
      price: null,
      image: imgEl ? absUrl(imgEl.getAttribute('data-src') || imgEl.getAttribute('src')) : '',
      description: Array.from(new Set(features)).slice(0, 12).join('\n'),
      extra: { datasheet: datasheet ? absUrl(datasheet.getAttribute('href')) : '', category, manufacturer: true },
    };
  }

  // --- Orbita Digital (PrestaShop, Espagne : prix TTC affiché, HT dans les métadonnées) ----------------
  function orbita() {
    const pairs = labelPairs($('main') || document.body);
    const pretax = meta('product:pretax_price:amount');
    const ttc = meta('product:price:amount');
    const img = $('img[src*="product_main"], img[data-src*="product_main"], .product-cover img, [class*="product-images" i] img');
    const src = img ? (img.getAttribute('data-src') || img.getAttribute('src') || '') : '';
    return {
      designation: text($('main h1, h1')),
      reference: findLabeled(pairs, REF_LABELS, CODE_RE),
      barcode: findLabeled(pairs, BARCODE_LABELS, /^\d{8,14}$/),
      brand: findLabeled(pairs, BRAND_LABELS),
      price: pretax && parseAmount(pretax)
        ? { amount: Math.round(parseAmount(pretax) * 100) / 100, currency: 'EUR', tax: 'HT', note: ttc ? `HT, soit ${String(parseAmount(ttc)).replace('.', ',')} € TTC avec la TVA espagnole` : 'HT' }
        : null,
      image: absUrl(src.replace(/-product_main\//, '-product_main_2x/')),
      description: text($('[id*="description" i] p, .product-description p, [class*="product-description-short" i]')).slice(0, 2000),
      supplier: 'Orbita Digital',
    };
  }

  // --- LO Multimedia (Dakar, prix en F CFA, site en JavaScript) -------------------------------------
  function lomultimedia() {
    const h1 = $('main h1') || $('h1');
    const title = text(h1);
    // Bloc produit : le plus proche ancêtre du titre qui contient le prix (les « produits similaires » ont aussi des prix)
    let box = h1;
    for (let i = 0; box && i < 5 && !PRICE_RE.test(text(box)); i++) box = box.parentElement;
    box = box || document.body;
    const m = text(box).match(PRICE_RE);
    const price = m ? priceFrom(m[0], 'XOF') : null;
    if (price) price.currency = 'XOF';
    // Marque : courte ligne du bloc dont le texte (sans espaces) figure dans le titre (« Light Wave » ↔ « Lightwave »)
    const squash = (t) => t.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
    const brand = $$('*', box).map((el) => (el.children.length ? '' : text(el)))
      .find((t) => t && t.length <= 30 && t !== title && !PRICE_RE.test(t) && !/stock|avis|partager/i.test(t) && squash(t).length >= 2 && squash(title).includes(squash(t))) || '';
    // Référence : code du titre (« LW-SIR-311 », « 981-000480 »)
    const codes = title.match(/\b[A-Z0-9]+(?:[-/][A-Z0-9]+)+\b/g) || [];
    const reference = codes.filter((c) => /\d/.test(c) && /[-/]/.test(c)).pop() || '';
    const img = title && $$('main img').find((i) => clean(i.getAttribute('alt')) === title);
    return {
      designation: title,
      reference,
      barcode: '',
      brand,
      price,
      image: img ? absUrl(img.getAttribute('src')) : '',
      description: text($('[role="tabpanel"]')).slice(0, 2000),
      supplier: 'LO Multimedia',
    };
  }

  // --- Générique --------------------------------------------------------------------------------
  function generic() {
    const main = $('main') || $('[role="main"]') || document.body;
    const pairs = labelPairs(main);
    const ht = labeledPrice(/\bH\.?\s?T\.?\b|hors\s+taxes?|excl\.?\s*(vat|tax)/i, main);
    const price = ht ? { ...ht, tax: 'HT' } : visiblePrice(main);
    return {
      designation: text($('h1')),
      reference: findLabeled(pairs, REF_LABELS, CODE_RE),
      barcode: findLabeled(pairs, BARCODE_LABELS, /^\d{8,14}$/),
      brand: findLabeled(pairs, BRAND_LABELS),
      price,
      image: '',
      description: '',
    };
  }

  // --- Fusion -----------------------------------------------------------------------------------
  const host = location.hostname;
  const site = /(^|\.)amazon\.[a-z.]+$/i.test(host) ? 'amazon'
    : /(^|\.)tevah\.[a-z.]+$/i.test(host) ? 'tevah'
      : /(^|\.)alibaba\.com$/i.test(host) ? 'alibaba'
        : /(^|\.)hikvision\.com$/i.test(host) ? 'hikvision'
          : /(^|\.)orbitadigital\.[a-z.]+$/i.test(host) ? 'orbita'
            : /(^|\.)lomultimedia\.com$/i.test(host) ? 'lomultimedia' : 'generic';
  const SITES = { amazon, tevah, alibaba, hikvision, orbita, lomultimedia };
  const sources = [];
  try { sources.push(SITES[site] ? SITES[site]() : {}); } catch (e) { sources.push({}); }
  for (const fn of [fromJsonLd, fromMicrodata, fromMeta]) {
    try { sources.push(fn()); } catch { sources.push({}); }
  }
  try { if (site !== 'amazon') sources.push(generic()); } catch { /* ignoré */ }

  const pick = (key) => {
    for (const s of sources) {
      const v = s[key];
      if (v && (typeof v !== 'object' || v.amount)) return v;
    }
    return key === 'price' ? null : '';
  };
  const result = {
    site,
    url: location.href.split('#')[0],
    origin: location.origin,
    host,
    designation: pick('designation').replace(/\s*[|–-]\s*(Amazon\.[a-z.]+|Tevah[^|–-]*|Alibaba\.com|Hikvision[^|–-]*)$/i, '').slice(0, 255),
    reference: pick('reference').slice(0, 100),
    barcode: pick('barcode').replace(/\D/g, '').slice(0, 100),
    brand: pick('brand').slice(0, 100),
    price: pick('price'),
    image: pick('image'),
    description: pick('description'),
    asin: (sources[0].extra || {}).asin || '',
    supplier: sources[0].supplier || '',
    datasheet: (sources[0].extra || {}).datasheet || '',
    category: (sources[0].extra || {}).category || '',
    manufacturer: !!(sources[0].extra || {}).manufacturer,
    selection: clean(String(window.getSelection ? window.getSelection() : '')).slice(0, 500),
  };
  // Amazon sans référence fabricant : l'ASIN sert de référence
  if (site === 'amazon' && !result.reference && result.asin) result.reference = result.asin;
  if (result.price && !result.price.currency) {
    result.price.currency = /\.fr$|\.de$|\.it$|\.es$|\.be$|\.nl$/.test(host) ? 'EUR' : '';
  }
  return result;
})();
