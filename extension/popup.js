/* Popup : connexion, lecture de la page, saisie et création de l'article dans Dash4,
   ou mise à jour d'un article existant (champs cochés, offre du fournisseur, image, liens). */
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
  target: null, // article existant à mettre à jour : { article, offers, links }
  checks: {}, // cases cochées ou décochées à la main dans la liste des changements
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
  if (!canCreate() && !canUpdate()) {
    show(null);
    message("Votre compte n'a pas le droit de créer ni de modifier des articles du stock.");
    return;
  }
  await loadArticleForm();
}
const canCreate = () => can(state.auth, 'stock.create');
const canUpdate = () => can(state.auth, 'stock.update');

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
    if (!canCreate() && !canUpdate()) {
      show(null);
      message("Votre compte n'a pas le droit de créer ni de modifier des articles du stock.");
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
  leaveTarget();
  $('findBox').hidden = !canUpdate();
  $('findBox').open = !canCreate();
  $('findResults').replaceChildren();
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
  if (state.target) return;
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
    li.append(link, ` — réf. ${a.reference || '—'}, stock ${a.quantity ?? 0}${a.is_active === false ? ' (désactivé)' : ''} `);
    if (canUpdate()) li.append(updateButton(a.id, 'small-button'));
    list.append(li);
  }
  box.replaceChildren(Object.assign(document.createElement('strong'), { textContent: 'Déjà dans le stock :' }), list);
  box.hidden = false;
}
form.reference.addEventListener('change', checkDuplicates);
form.barcode.addEventListener('change', checkDuplicates);

// --- Mise à jour d'un article existant ------------------------------------------------------------
function updateButton(id, className = '') {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Mettre à jour', className });
  b.addEventListener('click', () => selectTarget(id));
  return b;
}

let findTimer = null;
$('findInput').addEventListener('input', () => {
  clearTimeout(findTimer);
  findTimer = setTimeout(findArticles, 300);
});
async function findArticles() {
  const term = $('findInput').value.trim();
  const box = $('findResults');
  if (term.length < 2) { box.replaceChildren(); return; }
  try {
    const r = await api(`articles?active=all&per_page=8&search=${encodeURIComponent(term)}`);
    if (term !== $('findInput').value.trim()) return; // réponse en retard
    const items = (r.data || []).map((a) => {
      const li = document.createElement('li');
      const text = Object.assign(document.createElement('span'), { textContent: `${a.designation}${a.reference ? ` — ${a.reference}` : ''}` });
      li.append(text, updateButton(a.id));
      return li;
    });
    box.replaceChildren(...(items.length ? items : [Object.assign(document.createElement('li'), { className: 'hint', textContent: 'Aucun article.' })]));
  } catch (err) {
    box.replaceChildren(Object.assign(document.createElement('li'), { className: 'error', textContent: err.message }));
  }
}

/** Article à mettre à jour : sa fiche, ses fournisseurs (offres) et ses liens. */
async function selectTarget(id) {
  setErrors();
  try {
    const [article, offers, links] = await Promise.all([
      api(`articles/${id}`).then((r) => r.data),
      api(`articles/${id}/providers`).then((r) => r.data || []).catch(() => []),
      api(`articles/${id}/links`).then((r) => r.data || []).catch(() => []),
    ]);
    state.target = { article, offers, links };
    state.checks = {};
  } catch (err) {
    setErrors({ form: `Article introuvable : ${err.message}` });
    return;
  }
  const { webUrl } = await getSettings();
  const a = state.target.article;
  $('targetLink').textContent = a.designation;
  $('targetLink').href = `${webUrl}/stock/articles/${a.id}`;
  $('targetBox').hidden = false;
  $('findBox').open = false;
  $('duplicates').hidden = true;
  $('title').textContent = 'Mettre à jour un article';
  $('create').textContent = "Mettre à jour l'article";
  $('create').disabled = false;
  $('costLegend').textContent = 'Prix chez le fournisseur';
  // Image : remplacée seulement si l'article n'en a pas (cochable)
  $('imageLabel').textContent = a.image_url ? "Remplacer l'image" : "Ajouter l'image";
  form.withImage.checked = !a.image_url;
  // Liens déjà présents : pas de doublon proposé
  const has = (url) => state.target.links.some((l) => l.url === url);
  form.withLink.checked = !(state.page && has(state.page.url));
  if (state.page?.datasheet) form.withDatasheet.checked = !has(state.page.datasheet);
  renderChanges();
  $('targetBox').scrollIntoView({ block: 'nearest' });
}

function leaveTarget() {
  state.target = null;
  state.checks = {};
  $('targetBox').hidden = true;
  $('offerBox').hidden = true;
  $('title').textContent = 'Nouvel article Dash4';
  $('create').textContent = "Créer l'article";
  $('create').disabled = !canCreate();
  $('costLegend').textContent = "Prix d'achat";
  $('imageLabel').textContent = 'Image';
  form.withImage.checked = true;
  form.withLink.checked = true;
}
$('targetCancel').addEventListener('click', () => {
  leaveTarget();
  checkDuplicates();
});

const categoryLabel = (value) => form.category.querySelector(`option[value="${value}"]`)?.textContent || value || '';
/** Champs comparés : [clé, libellé, valeur actuelle, valeur de la page (champ du formulaire)]. */
function changeFields() {
  const a = state.target.article;
  const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
  return [
    ['designation', 'Désignation', a.designation, clean(form.designation.value)],
    ['reference', 'Référence', a.reference, form.reference.value.trim()],
    ['barcode', 'Code-barres', a.barcode, form.barcode.value.trim()],
    ['brand', 'Marque', a.brand?.name, form.brand.value.trim()],
    ['category', 'Catégorie', categoryLabel(a.category?.value), categoryLabel(form.category.value), a.category?.value, form.category.value],
    ['unit', 'Unité', a.unit, form.unit.value.trim()],
    ['description', 'Description', a.description, form.description.value.trim()],
  ];
}
const cut = (v, n = 70) => (String(v).length > n ? `${String(v).slice(0, n - 1)}…` : String(v));

/** Liste des changements (champ par champ) et case de l'offre du fournisseur. */
function renderChanges() {
  if (!state.target) return;
  const items = [];
  for (const [key, label, current, next, rawCurrent, rawNext] of changeFields()) {
    const same = norm(rawCurrent ?? current) === norm(rawNext ?? next);
    if (!next || same) continue;
    const checked = state.checks[key] ?? !current;
    const input = Object.assign(document.createElement('input'), { type: 'checkbox', checked, name: `change_${key}` });
    input.addEventListener('change', () => { state.checks[key] = input.checked; });
    const text = document.createElement('span');
    text.append(`${label} : `);
    if (current) text.append(Object.assign(document.createElement('span'), { className: 'was', textContent: cut(current) }), ' → ');
    else text.append(Object.assign(document.createElement('span'), { className: 'empty', textContent: '(vide)' }), ' → ');
    text.append(cut(next));
    const li = document.createElement('li');
    li.append(Object.assign(document.createElement('label'), {}));
    li.firstChild.append(input, text);
    items.push(li);
  }
  $('changes').replaceChildren(...(items.length ? items : [Object.assign(document.createElement('li'), { className: 'hint', textContent: 'Les champs sont identiques à la fiche.' })]));
  renderOffer();
}

/** Offre du fournisseur saisi : mise à jour (ou ajout) de sa référence, de son prix et du lien de la page. */
function renderOffer() {
  const name = form.provider.value.trim();
  $('offerBox').hidden = !state.target || !name;
  if (!state.target || !name) return;
  const provider = findByName(state.providers, name);
  const offer = provider && state.target.offers.find((o) => o.provider_id === provider.id);
  const principal = provider && state.target.article.provider_id === provider.id;
  const what = can(state.auth, 'costs.view') ? 'prix, référence et lien' : 'référence et lien';
  $('offerLabel').textContent = offer
    ? `Mettre à jour l'offre de ${provider.name} (${what})${principal ? ' — fournisseur principal : son prix devient le coût' : ''}`
    : `Ajouter ${name} aux fournisseurs de l'article (${what})${state.target.article.provider_id ? '' : ' — il deviendra le fournisseur principal'}`;
}
for (const field of ['designation', 'reference', 'barcode', 'brand', 'unit', 'description']) form[field].addEventListener('input', renderChanges);
form.category.addEventListener('change', renderChanges);
form.provider.addEventListener('input', renderOffer);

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
  if (state.target) updateArticle(permission, wantImage);
  else createArticle(permission, wantImage);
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
      ...priceFields(),
    };

    const article = (await api('articles', { method: 'POST', body })).data;
    browser.storage.local.set({ lastCategory: form.category.value });

    // Offre du fournisseur principal (créée avec l'article) : lien de la page et référence chez lui (ASIN pour Amazon)
    if (provider.id && page && /^https?:/.test(page.url)) {
      try {
        const offer = ((await api(`articles/${article.id}/providers`)).data || []).find((o) => o.provider_id === provider.id);
        const providerReference = (page.site === 'amazon' && page.asin) || null;
        if (offer) await api(`article-providers/${offer.id}`, { method: 'PATCH', body: { url: page.url.slice(0, 2000), ...(providerReference ? { provider_reference: providerReference } : {}) } });
      } catch { /* l'offre se complète depuis Dash4 */ }
    }

    await attachExtras(article.id, permission, wantImage, body.reference, notes);
    await finish(article, notes, 'Article créé');
  } catch (err) {
    if (err.status === 401) { show('login'); message(err.message); return; }
    setErrors(Object.keys(err.errors || {}).length ? err.errors : { form: err.message });
  } finally {
    button.disabled = false;
    button.textContent = "Créer l'article";
  }
}

/** Prix saisi, pour l'API (F CFA → coût ; euro ou dollar → prix à l'étranger). */
function priceFields() {
  if (!can(state.auth, 'costs.view')) return {};
  const amount = parseAmount(form.price.value);
  if (!amount) return {};
  return form.currency.value === 'XOF'
    ? { unit_cost: Math.round(amount) }
    : { foreign_price: amount, foreign_currency: form.currency.value };
}

async function updateArticle(permission, wantImage) {
  setErrors();
  const button = $('create');
  button.disabled = true;
  button.textContent = 'Mise à jour…';
  const notes = [];
  const { article, offers } = state.target;
  try {
    const page = state.page;
    const selected = (key) => !!form.elements[`change_${key}`]?.checked;
    const body = {};
    for (const [key, , , next, , rawNext] of changeFields()) {
      if (!selected(key)) continue;
      if (key === 'brand') continue;
      body[key] = key === 'designation' ? next.slice(0, 255) : (rawNext ?? next) || null;
    }
    if (selected('brand')) {
      const brand = await resolveId('brands', form.brand.value, state.brands);
      if (brand.error) notes.push(`Marque non créée : ${brand.error}`);
      if (brand.created) notes.push(`Marque « ${form.brand.value.trim()} » créée.`);
      if (brand.id) body.brand_id = brand.id;
    }
    if (Object.keys(body).length) {
      await api(`articles/${article.id}`, { method: 'PATCH', body });
      notes.push(`Fiche modifiée : ${Object.keys(body).map((k) => ({ brand_id: 'marque', designation: 'désignation', reference: 'référence', barcode: 'code-barres', category: 'catégorie', unit: 'unité', description: 'description' }[k] || k)).join(', ')}.`);
    }

    // Offre du fournisseur (référence chez lui, prix, lien de la page)
    if (!$('offerBox').hidden && form.withOffer.checked) {
      const provider = await resolveId('providers', form.provider.value, state.providers, page && /^https?:/.test(page.origin) ? { website: page.origin } : {});
      if (provider.error) notes.push(`Fournisseur non créé : ${provider.error}`);
      if (provider.created) notes.push(`Fournisseur « ${form.provider.value.trim()} » créé.`);
      if (provider.id) {
        const payload = {
          provider_reference: ((page?.site === 'amazon' && page.asin) || form.reference.value.trim() || '').slice(0, 100) || null,
          ...(page && /^https?:/.test(page.url) ? { url: page.url.slice(0, 2000) } : {}),
          ...priceFields(),
          is_active: true,
        };
        const offer = offers.find((o) => o.provider_id === provider.id);
        try {
          if (offer) await api(`article-providers/${offer.id}`, { method: 'PATCH', body: payload });
          else await api(`articles/${article.id}/providers`, { method: 'POST', body: { ...payload, provider_id: provider.id } });
          const name = form.provider.value.trim();
          notes.push(offer ? `Offre de ${name} mise à jour.` : `${name} ajouté aux fournisseurs de l'article.`);
          if ((article.provider_id ?? provider.id) === provider.id && (payload.unit_cost != null || payload.foreign_price != null)) notes.push("Fournisseur principal : son prix est le nouveau coût de l'article.");
        } catch (err) {
          notes.push(`Offre du fournisseur non enregistrée : ${err.message}`);
        }
      }
    }

    await attachExtras(article.id, permission, wantImage, form.reference.value.trim() || article.reference, notes);
    if (!notes.length) notes.push('Rien à changer.');
    finish(article, notes, 'Article mis à jour');
  } catch (err) {
    if (err.status === 401) { show('login'); message(err.message); return; }
    setErrors(Object.keys(err.errors || {}).length ? err.errors : { form: err.message });
  } finally {
    button.disabled = false;
    button.textContent = "Mettre à jour l'article";
  }
}

/** Image, lien de la page et fiche technique (création et mise à jour). */
async function attachExtras(articleId, permission, wantImage, reference, notes) {
  const page = state.page;
  if (wantImage) {
    if (await permission) {
      try { await uploadImage(articleId, $('image').src); notes.push('Image jointe.'); } catch (err) { notes.push(`Image non jointe : ${err.message}.`); }
    } else {
      notes.push("Image non jointe : accès au site de l'image refusé.");
    }
  }
  if (form.withLink.checked && page && /^https?:/.test(page.url)) {
    try {
      await api(`articles/${articleId}/links`, { method: 'POST', body: { label: `${siteLabel(page)} — ${reference || 'fiche produit'}`.slice(0, 255), url: page.url.slice(0, 2048) } });
      notes.push('Lien de la page ajouté.');
    } catch (err) { notes.push(`Lien non ajouté : ${err.message}`); }
  }
  if (form.withDatasheet.checked && page?.datasheet) {
    try {
      await api(`articles/${articleId}/links`, { method: 'POST', body: { label: `Fiche technique ${siteLabel(page)} — ${reference || ''}`.trim().slice(0, 255), url: page.datasheet.slice(0, 2048) } });
      notes.push('Fiche technique ajoutée aux liens.');
    } catch (err) { notes.push(`Fiche technique non ajoutée : ${err.message}`); }
  }
}

/** Écran de fin : notes, lien vers la fiche, sélections au clic droit oubliées. */
async function finish(article, notes, title) {
  const store = browser.storage.session || browser.storage.local;
  if (state.tab) {
    store.remove(`picks:${state.tab.id}`);
    browser.action.setBadgeText({ tabId: state.tab.id, text: '' });
  }
  const { webUrl } = await getSettings();
  $('doneTitle').textContent = title;
  $('doneName').textContent = article.designation;
  $('doneNotes').replaceChildren(...notes.map((n) => Object.assign(document.createElement('li'), { textContent: n })));
  $('open').href = `${webUrl}/stock/articles/${article.id}`;
  show('done');
}

init().catch((err) => message(err.message));
