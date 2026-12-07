/*
 * 1. Mises à jour : voir plus bas.
 * 2. Menu contextuel sur un texte sélectionné : « Dash4 › Utiliser comme désignation / référence / … ».
 * La valeur est gardée pour l'onglet (storage.session) et remplace celle lue automatiquement à l'ouverture de la popup.
 */
const FIELDS = {
  designation: 'Désignation',
  reference: 'Référence',
  barcode: 'Code-barres',
  brand: 'Marque',
  price: 'Prix',
  description: 'Description',
};

const store = browser.storage.session || browser.storage.local;

browser.runtime.onInstalled.addListener(() => {
  browser.contextMenus.removeAll().then(() => {
    browser.contextMenus.create({ id: 'dash4', title: 'Dash4 : utiliser comme…', contexts: ['selection'] });
    for (const [key, label] of Object.entries(FIELDS)) {
      browser.contextMenus.create({ id: `dash4-${key}`, parentId: 'dash4', title: label, contexts: ['selection'] });
    }
    browser.contextMenus.create({ id: 'dash4-sep', parentId: 'dash4', type: 'separator', contexts: ['selection'] });
    browser.contextMenus.create({ id: 'dash4-clear', parentId: 'dash4', title: 'Oublier les sélections de cet onglet', contexts: ['selection'] });
  });
});

browser.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || !String(info.menuItemId).startsWith('dash4-')) return;
  const key = `picks:${tab.id}`;
  const field = String(info.menuItemId).slice(6);
  if (field === 'clear') {
    await store.remove(key);
    browser.action.setBadgeText({ tabId: tab.id, text: null });
    return;
  }
  const current = (await store.get(key))[key] || { url: tab.url, values: {} };
  if (current.url !== tab.url) current.values = {};
  current.url = tab.url;
  current.values[field] = String(info.selectionText || '').replace(/\s+/g, ' ').trim();
  await store.set({ [key]: current });
  browser.action.setBadgeBackgroundColor({ tabId: tab.id, color: '#0f766e' });
  browser.action.setBadgeText({ tabId: tab.id, text: String(Object.keys(current.values).length) });
});

// Une autre page dans l'onglet : les sélections ne valent plus
browser.tabs.onUpdated.addListener((tabId, change) => {
  if (change.url) {
    store.remove(`picks:${tabId}`);
    browser.action.setBadgeText({ tabId, text: null });
  }
});
browser.tabs.onRemoved.addListener((tabId) => store.remove(`picks:${tabId}`));

// --- Mises à jour ----------------------------------------------------------------------------------
// Deux mécanismes :
//  - version signée : Firefox lit updates.json (update_url du manifeste) et installe seul la nouvelle version ;
//    on lui demande de vérifier toutes les 6 heures et on applique la mise à jour dès qu'elle est téléchargée ;
//  - dans tous les cas : comparaison avec la dernière release GitHub, signalée par « ↑ » sur l'icône et un bandeau
//    dans la popup (bouton « Mettre à jour »).
const RELEASES_API = 'https://api.github.com/repos/desmond8500/dash4firefox/releases?per_page=10';
const CHECK_EVERY_MINUTES = 6 * 60;

/** -1, 0 ou 1 : « 1.10.0 » > « 1.9.2 » */
function compareVersions(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  }
  return 0;
}

async function checkForUpdate() {
  const current = browser.runtime.getManifest().version;
  const state = { current, checkedAt: new Date().toISOString(), latest: null, error: '' };
  // Mise à jour gérée par Firefox (installation signée)
  try {
    const res = await browser.runtime.requestUpdateCheck();
    state.firefox = res && res.status; // update_available | no_update | throttled
  } catch { state.firefox = 'unavailable'; /* module temporaire ou non signé */ }
  // Dernière release GitHub
  try {
    const res = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    const releases = (await res.json()).filter((r) => !r.draft);
    const best = releases
      .map((r) => {
        const asset = (r.assets || []).find((a) => a.name.endsWith('.xpi'));
        return asset && { version: r.tag_name.replace(/^v/, ''), signed: !r.prerelease, url: asset.browser_download_url, page: r.html_url, notes: (r.body || '').slice(0, 300) };
      })
      .filter(Boolean)
      // Une version signée est préférée ; une non signée n'est proposée que si elle est plus récente
      .sort((x, y) => compareVersions(y.version, x.version) || (y.signed - x.signed))[0];
    if (best && compareVersions(best.version, current) > 0) state.latest = best;
  } catch (e) {
    state.error = e.message || String(e);
  }
  await browser.storage.local.set({ update: state });
  browser.action.setBadgeBackgroundColor({ color: '#d97706' });
  browser.action.setBadgeText({ text: state.latest ? '↑' : '' });
  browser.action.setTitle({ title: state.latest ? `Dash4 — version ${state.latest.version} disponible` : 'Créer un article Dash4' });
  return state;
}

// Firefox a téléchargé une nouvelle version signée : on l'applique tout de suite (sinon au prochain redémarrage)
browser.runtime.onUpdateAvailable.addListener(() => browser.runtime.reload());

browser.alarms.create('dash4-update', { delayInMinutes: 1, periodInMinutes: CHECK_EVERY_MINUTES });
browser.alarms.onAlarm.addListener((alarm) => { if (alarm.name === 'dash4-update') checkForUpdate(); });
browser.runtime.onStartup.addListener(() => checkForUpdate());
browser.runtime.onInstalled.addListener(() => checkForUpdate());
browser.runtime.onMessage.addListener((msg) => (msg && msg.type === 'check-update' ? checkForUpdate() : undefined));
