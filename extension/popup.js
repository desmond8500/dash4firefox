/* Popup : connexion, lecture de la page, saisie et création de l'article dans Dash4. */
const $ = (id) => document.getElementById(id);
const loginForm = $('login');
const form = $('article');
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

const state = {
  auth: null,
  tab: null,
  page: null, // ce que extract.js a lu
  brands: [],
  providers: [],
  importCosts: null,
  clientUuid: crypto.randomUUID(),
  imageNeedsPermission: false,
};

function show(section) {
  for (const id of ['login', 'article', 'done']) $(id).hidden = id !== section;
}
function message(text) {
  $('message').textContent = text || '';
  $('message').hidden = !text;
}
function setErrors(errors = {}) {
  document.querySelectorAll('[data-error]').forEach((el) => { el.textContent = ''; });
  for (const [field, list] of Object.entries(errors)) {
    const el = document.querySelector(`[data-error="${field}"]`) || document.querySelector('[data-error="form"]');
    el.textContent = [].concat(list)[0] || '';
  }
}
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const findByName = (list, name) => list.find((x) => norm(x.name) === norm(name));
const fmtCfa = (n) => `${Math.round(n).toLocaleString('fr-FR')} F CFA`;

/** « 1 234,56 € » → 1234.56 (pour une sélection faite au clic droit). */
function parseAmount(raw) {
  let s = String(raw || '').replace(/[^\d.,]/g, '');
  if (!s) return null;
  const c = s.lastIndexOf(','), d = s.lastIndexOf('.');
  if (c > -1 && d > -1) s = c > d ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (c > -1) s = s.length - c - 1 === 3 && s.indexOf(',') === c && s.length > 4 ? s.replace(',', '') : s.replace(/,/g, '.');
  const n = parseFloat(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}
const currencyOf = (s) => (/€|eur/i.test(s) ? 'EUR' : /cfa|xof/i.test(s) ? 'XOF' : /\$|usd/i.test(s) ? 'USD' : '');

function siteLabel(page) {
  if (!page) return '';
  if (page.site === 'amazon') return 'Amazon';
  if (page.site === 'tevah') return 'Tevah';
  if (page.site === 'alibaba') return 'Alibaba';
  if (page.site === 'hikvision') return 'Hikvision';
  if (page.site === 'orbita') return 'Orbita Digital';
  if (page.site === 'lomultimedia') return 'LO Multimedia';
  const parts = page.host.replace(/^www\./, '').split('.');
  const name = parts.length > 1 ? parts[parts.length - 2] : parts[0];
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// --- Démarrage -------------------------------------------------------------------------------
async function init() {
  renderUpdate();
  const pattern = await apiOriginPattern();
  if (pattern && !(await browser.permissions.contains({ origins: [pattern] }))) {
    message("L'extension n'a pas accès à l'adresse de l'API : ouvrez les options (⚙) et enregistrez-la à nouveau.");
    return;
  }
  state.auth = await getAuth();
  if (!state.auth) {
    show('login');
    loginForm.email.focus();
    return;
  }
  renderWho();
  if (!can(state.auth, 'stock.create')) {
    show(null);
    message("Votre compte n'a pas le droit de créer des articles du stock.");
    return;
  }
  await loadArticleForm();
}

// --- Mise à jour disponible -----------------------------------------------------------------------
async function renderUpdate() {
  const { update } = await browser.storage.local.get('update');
  const box = $('update');
  const latest = update && update.latest;
  if (!latest || compareVersion(latest.version, browser.runtime.getManifest().version) <= 0) { box.hidden = true; return; }
  $('updateText').textContent = latest.signed
    ? `Version ${latest.version} disponible.`
    : `Version ${latest.version} disponible (non signée : à charger dans about:debugging).`;
  $('updateButton').onclick = () => {
    browser.tabs.create({ url: latest.signed ? latest.url : latest.page });
    window.close();
  };
  box.hidden = false;
}
function compareVersion(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  return 0;
}

function renderWho() {
  const u = state.auth?.user;
  $('who').textContent = u ? (u.full_name || u.email) : '';
  $('who').title = u ? `${u.full_name || ''} — ${u.email || ''}` : '';
}

// --- Connexion -------------------------------------------------------------------------------
loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = loginForm.querySelector('button');
  button.disabled = true;
  setErrors();
  try {
    state.auth = await login(loginForm.email.value.trim(), loginForm.password.value);
    loginForm.password.value = '';
    renderWho();
    if (!can(state.auth, 'stock.create')) {
      show(null);
      message("Votre compte n'a pas le droit de créer des articles du stock.");
      return;
    }
    await loadArticleForm();
  } catch (err) {
    document.querySelector('[data-error="login"]').textContent = err.message;
  } finally {
    button.disabled = false;
  }
});

// --- Lecture de la page ----------------------------------------------------------------------
async function readPage() {
  [state.tab] = await browser.tabs.query({ active: true, currentWindow: true });
  try {
    const [res] = await browser.scripting.executeScript({ target: { tabId: state.tab.id }, files: ['extract.js'] });
    return res?.result || null;
  } catch {
    return null;
  }
}

async function readPicks() {
  const store = browser.storage.session || browser.storage.local;
  const key = `picks:${state.tab.id}`;
  const picks = (await store.get(key))[key];
  return picks && picks.url === state.tab.url ? picks.values : {};
}

async function loadArticleForm() {
  show('article');
  message('');
  setErrors();
  form.reset();
  state.clientUuid = crypto.randomUUID();
  const showCost = can(state.auth, 'costs.view');
  $('costBox').hidden = !showCost;

  const [page, lists, settings] = await Promise.all([readPage(), loadLists(), browser.storage.local.get('lastCategory')]);
  state.page = page;
  const picks = state.tab ? await readPicks() : {};

  if (!page) {
    $('source').textContent = 'Cette page ne peut pas être lue (page interne de Firefox ou site protégé) : remplissez les champs.';
  } else {
    const what = page.site === 'generic' ? 'Lu sur' : `Fiche ${siteLabel(page)} :`;
    $('source').textContent = `${what} ${page.host}`;
  }
  const v = { ...(page || {}) };
  const set = (name, value, picked) => {
    if (!form[name]) return;
    form[name].value = value || '';
    form[name].classList.toggle('picked', !!picked);
    if (picked) form[name].title = 'Valeur choisie par sélection (clic droit)';
  };
  set('designation', picks.designation || v.designation, picks.designation);
  set('reference', picks.reference || v.reference, picks.reference);
  set('barcode', (picks.barcode || v.barcode || '').replace(/\s/g, ''), picks.barcode);
  set('brand', picks.brand || v.brand, picks.brand);
  set('description', picks.description || v.description, picks.description);
  // Catégorie proposée par la page (gamme Hikvision : enregistreur → centrale…), sinon la dernière choisie
  form.category.value = v.category || settings.lastCategory || 'device';

  // Fournisseur : celui du site s'il existe, sinon son nom (créé à l'enregistrement)
  // (Alibaba : le vendeur de la fiche est le fournisseur)
  const label = siteLabel(page);
  const supplier = page?.supplier || '';
  const existingProvider = (supplier && findByName(state.providers, supplier))
    || (!supplier && label && state.providers.find((p) => norm(p.name).includes(norm(label))));
  // Site d'un fabricant (Hikvision) : ce n'est pas un fournisseur, le champ reste à remplir
  form.provider.value = page?.manufacturer ? '' : existingProvider ? existingProvider.name : supplier || label;

  // Prix
  let price = v.price && v.price.amount ? { ...v.price } : null;
  if (picks.price) price = { amount: parseAmount(picks.price), currency: currencyOf(picks.price) || price?.currency || '' };
  if (showCost && price && price.amount) {
    form.price.value = String(price.amount).replace('.', ',');
    form.price.classList.toggle('picked', !!picks.price);
    if (['EUR', 'USD', 'XOF'].includes(price.currency)) form.currency.value = price.currency;
    state.priceNote = price.currency && !['EUR', 'USD', 'XOF'].includes(price.currency)
      ? `Prix lu en ${price.currency} : convertissez-le en euro, en dollar ou en F CFA.`
      : price.note ? `Prix ${price.note}.`
        : price.tax === 'HT' ? 'Prix hors taxes lu sur la page.' : '';
  } else {
    state.priceNote = !showCost || !page ? ''
      : page.manufacturer ? 'Site du fabricant : pas de prix, saisissez celui de votre fournisseur.'
        : 'Aucun prix trouvé sur la page.';
  }
  updateCostHint();

  // Image
  const image = v.image;
  $('imageBox').hidden = !image;
  if (image) {
    $('image').src = image;
    try {
      state.imageOrigin = `${new URL(image).origin}/*`;
      state.imageNeedsPermission = !(await browser.permissions.contains({ origins: [state.imageOrigin] }));
    } catch {
      state.imageNeedsPermission = false;
    }
  }

  // Fiche technique (PDF) proposée en lien
  $('datasheetBox').hidden = !v.datasheet;
  form.withDatasheet.checked = !!v.datasheet;

  updateHints();
  checkDuplicates();
  form.designation.focus();
  return lists;
}

async function loadLists() {
  const tasks = [
    api('brands').then((r) => { state.brands = r.data || []; }).catch(() => { state.brands = []; }),
    api('providers?per_page=100').then((r) => { state.providers = r.data || []; }).catch(() => { state.providers = []; }),
  ];
  if (can(state.auth, 'costs.view')) {
    tasks.push(api('articles/import-costs').then((r) => { state.importCosts = r.data; }).catch(() => { state.importCosts = null; }));
  }
  await Promise.all(tasks);
  $('brands').replaceChildren(...state.brands.map((b) => Object.assign(document.createElement('option'), { value: b.name })));
  $('providers').replaceChildren(...state.providers.map((p) => Object.assign(document.createElement('option'), { value: p.name })));
}

// --- Indications -------------------------------------------------------------------------------
function updateHints() {
  const hint = (field, list) => {
    const value = form[field].value.trim();
    document.querySelector(`[data-hint="${field}"]`).textContent = value && !findByName(list, value) ? 'Nouveau : sera créé' : '';
  };
  hint('brand', state.brands);
  hint('provider', state.providers);
}
function updateCostHint() {
  const amount = parseAmount(form.price.value);
  const currency = form.currency.value;
  let text = state.priceNote || '';
  const ic = state.importCosts;
  if (amount && ic && currency !== 'XOF' && ic.rates?.[currency]) {
    const cfa = amount * ic.rates[currency] * (1 + (ic.tax_rate || 0) / 100) + (ic.shipping || 0);
    text = `${text ? `${text} ` : ''}Coût d'achat ≈ ${fmtCfa(cfa)} (taxe ${ic.tax_rate} % et port ${fmtCfa(ic.shipping)} compris).`;
  }
  $('costHint').textContent = text;
}
form.brand.addEventListener('input', updateHints);
form.provider.addEventListener('input', updateHints);
form.price.addEventListener('input', updateCostHint);
form.currency.addEventListener('change', updateCostHint);

async function checkDuplicates() {
  const terms = [form.reference.value.trim(), form.barcode.value.trim()].filter((t) => t.length >= 3);
  const box = $('duplicates');
  box.hidden = true;
  if (!terms.length) return;
  const { webUrl } = await getSettings();
  const found = new Map();
  for (const term of new Set(terms)) {
    try {
      const r = await api(`articles?active=all&per_page=5&search=${encodeURIComponent(term)}`);
      for (const a of r.data || []) {
        if (norm(a.reference) === norm(term) || norm(a.barcode) === norm(term)) found.set(a.id, a);
      }
    } catch { /* la vérification n'empêche pas la création */ }
  }
  if (!found.size) return;
  const list = document.createElement('ul');
  for (const a of found.values()) {
    const li = document.createElement('li');
    const link = Object.assign(document.createElement('a'), { href: `${webUrl}/stock/articles/${a.id}`, target: '_blank', rel: 'noopener', textContent: a.designation });
    li.append(link, ` — réf. ${a.reference || '—'}, stock ${a.quantity ?? 0}${a.is_active === false ? ' (désactivé)' : ''}`);
    list.append(li);
  }
  box.replaceChildren(Object.assign(document.createElement('strong'), { textContent: 'Déjà dans le stock :' }), list);
  box.hidden = false;
}
form.reference.addEventListener('change', checkDuplicates);
form.barcode.addEventListener('change', checkDuplicates);

$('reload').addEventListener('click', () => loadArticleForm());
$('settings').addEventListener('click', () => browser.runtime.openOptionsPage());
$('again').addEventListener('click', () => loadArticleForm());

// --- Création ----------------------------------------------------------------------------------
async function resolveId(kind, name, list, extra = {}) {
  const value = name.trim();
  if (!value) return { id: null };
  const existing = findByName(list, value);
  if (existing) return { id: existing.id };
  try {
    const r = await api(kind, { method: 'POST', body: { name: value, ...extra } });
    list.push(r.data);
    return { id: r.data.id, created: true };
  } catch (err) {
    return { id: null, error: err.message };
  }
}

async function uploadImage(articleId, url) {
  const res = await fetch(url, { credentials: 'omit' });
  if (!res.ok) throw new Error(`image introuvable (${res.status})`);
  const blob = await res.blob();
  const type = (blob.type || '').split(';')[0];
  if (!ALLOWED_IMAGE_TYPES.includes(type)) throw new Error(`format ${type || 'inconnu'} non accepté (JPEG, PNG ou WebP)`);
  if (blob.size > MAX_IMAGE_BYTES) throw new Error('image de plus de 4 Mo');
  const fd = new FormData();
  fd.append('image', blob, `image.${type.split('/')[1].replace('jpeg', 'jpg')}`);
  await api(`articles/${articleId}/image`, { method: 'POST', body: fd });
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  // Accès à l'hôte de l'image : demandé tout de suite, pendant le clic
  const wantImage = !$('imageBox').hidden && form.withImage.checked;
  const permission = wantImage && state.imageNeedsPermission
    ? browser.permissions.request({ origins: [state.imageOrigin] }).catch(() => false)
    : Promise.resolve(true);
  createArticle(permission, wantImage);
});

async function createArticle(permission, wantImage) {
  setErrors();
  const designation = form.designation.value.replace(/\s+/g, ' ').trim();
  if (!designation) {
    setErrors({ designation: 'La désignation est obligatoire.' });
    form.designation.focus();
    return;
  }
  const button = $('create');
  button.disabled = true;
  button.textContent = 'Création…';
  const notes = [];
  try {
    const page = state.page;
    const [brand, provider] = await Promise.all([
      resolveId('brands', form.brand.value, state.brands),
      resolveId('providers', form.provider.value, state.providers, page && /^https?:/.test(page.origin) ? { website: page.origin } : {}),
    ]);
    if (brand.error) notes.push(`Marque non créée : ${brand.error}`);
    if (provider.error) notes.push(`Fournisseur non créé : ${provider.error}`);
    if (brand.created) notes.push(`Marque « ${form.brand.value.trim()} » créée.`);
    if (provider.created) notes.push(`Fournisseur « ${form.provider.value.trim()} » créé.`);

    const body = {
      client_uuid: state.clientUuid,
      designation: designation.slice(0, 255),
      reference: form.reference.value.trim() || null,
      barcode: form.barcode.value.trim() || null,
      category: form.category.value,
      unit: form.unit.value.trim() || null,
      description: form.description.value.trim() || null,
      brand_id: brand.id,
      provider_id: provider.id,
    };
    if (can(state.auth, 'costs.view')) {
      const amount = parseAmount(form.price.value);
      if (amount) {
        if (form.currency.value === 'XOF') body.unit_cost = Math.round(amount);
        else Object.assign(body, { foreign_price: amount, foreign_currency: form.currency.value });
      }
    }

    const article = (await api('articles', { method: 'POST', body })).data;
    browser.storage.local.set({ lastCategory: form.category.value });

    if (wantImage) {
      if (await permission) {
        try { await uploadImage(article.id, $('image').src); notes.push('Image jointe.'); } catch (err) { notes.push(`Image non jointe : ${err.message}.`); }
      } else {
        notes.push("Image non jointe : accès au site de l'image refusé.");
      }
    }
    if (form.withLink.checked && page && /^https?:/.test(page.url)) {
      try {
        await api(`articles/${article.id}/links`, { method: 'POST', body: { label: `${siteLabel(page)} — ${body.reference || 'fiche produit'}`.slice(0, 255), url: page.url.slice(0, 2048) } });
        notes.push('Lien de la page ajouté.');
      } catch (err) { notes.push(`Lien non ajouté : ${err.message}`); }
    }

    if (form.withDatasheet.checked && page?.datasheet) {
      try {
        await api(`articles/${article.id}/links`, { method: 'POST', body: { label: `Fiche technique ${siteLabel(page)} — ${body.reference || ''}`.trim().slice(0, 255), url: page.datasheet.slice(0, 2048) } });
        notes.push('Fiche technique ajoutée aux liens.');
      } catch (err) { notes.push(`Fiche technique non ajoutée : ${err.message}`); }
    }

    const store = browser.storage.session || browser.storage.local;
    if (state.tab) {
      store.remove(`picks:${state.tab.id}`);
      browser.action.setBadgeText({ tabId: state.tab.id, text: '' });
    }
    const { webUrl } = await getSettings();
    $('doneName').textContent = article.designation;
    $('doneNotes').replaceChildren(...notes.map((n) => Object.assign(document.createElement('li'), { textContent: n })));
    $('open').href = `${webUrl}/stock/articles/${article.id}`;
    show('done');
  } catch (err) {
    if (err.status === 401) { show('login'); message(err.message); return; }
    setErrors(Object.keys(err.errors || {}).length ? err.errors : { form: err.message });
  } finally {
    button.disabled = false;
    button.textContent = "Créer l'article";
  }
}

init().catch((err) => message(err.message));
