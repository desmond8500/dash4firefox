/*
 * Menu contextuel sur un texte sélectionné : « Dash4 › Utiliser comme désignation / référence / … ».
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
    browser.action.setBadgeText({ tabId: tab.id, text: '' });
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
    browser.action.setBadgeText({ tabId, text: '' });
  }
});
browser.tabs.onRemoved.addListener((tabId) => store.remove(`picks:${tabId}`));
