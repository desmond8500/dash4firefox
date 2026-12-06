/* Réglages, session et appels à l'API Dash4 (partagés par la popup et la page d'options). */
const DEFAULTS = {
  apiUrl: 'https://api.dash4.yonkou.info/api',
  webUrl: 'https://dash4.yonkou.info',
};

async function getSettings() {
  const { settings } = await browser.storage.local.get('settings');
  return { ...DEFAULTS, ...(settings || {}) };
}
async function saveSettings(values) {
  const clean = (u) => String(u || '').trim().replace(/\/+$/, '');
  await browser.storage.local.set({ settings: { apiUrl: clean(values.apiUrl) || DEFAULTS.apiUrl, webUrl: clean(values.webUrl) || DEFAULTS.webUrl } });
}
async function getAuth() {
  const { auth } = await browser.storage.local.get('auth');
  if (!auth || !auth.token) return null;
  if (auth.expires_at && new Date(auth.expires_at) < new Date()) {
    await browser.storage.local.remove('auth');
    return null;
  }
  return auth;
}
const can = (auth, permission) => !!auth && Array.isArray(auth.user?.permissions) && auth.user.permissions.includes(permission);

class ApiError extends Error {
  constructor(message, status, errors = {}) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

/** Appel JSON (ou FormData) à /api/v1/… avec le jeton de la session. */
async function api(path, { method = 'GET', body, token } = {}) {
  const { apiUrl } = await getSettings();
  const auth = token ? { token } : await getAuth();
  const headers = { Accept: 'application/json' };
  if (auth?.token) headers.Authorization = `Bearer ${auth.token}`;
  let payload = body;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`${apiUrl}/v1/${path.replace(/^\//, '')}`, { method, headers, body: payload });
  } catch {
    throw new ApiError("Impossible de joindre l'API Dash4. Vérifiez la connexion et l'adresse dans les options.", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    await browser.storage.local.remove('auth');
    throw new ApiError('Session expirée : reconnectez-vous.', 401);
  }
  if (!res.ok) {
    const firstError = data.errors ? Object.values(data.errors).flat()[0] : '';
    throw new ApiError(data.message && !firstError ? data.message : firstError || data.message || `Erreur ${res.status}`, res.status, data.errors || {});
  }
  return data;
}

async function login(email, password) {
  const data = await api('auth/login', { method: 'POST', body: { email, password, device_name: 'Extension Firefox' }, token: '' });
  const auth = { token: data.token, expires_at: data.expires_at, user: data.user };
  await browser.storage.local.set({ auth });
  return auth;
}
async function logout() {
  try { await api('auth/logout', { method: 'POST' }); } catch { /* jeton déjà invalide */ }
  await browser.storage.local.remove('auth');
}

/** L'origine de l'API est-elle autorisée ? (adresse personnalisée : permission à demander) */
async function apiOriginPattern() {
  const { apiUrl } = await getSettings();
  try { return `${new URL(apiUrl).origin}/*`; } catch { return null; }
}
