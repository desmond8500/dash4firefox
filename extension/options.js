const form = document.getElementById('form');
const status = document.getElementById('status');

async function render() {
  const s = await getSettings();
  form.apiUrl.value = s.apiUrl;
  form.webUrl.value = s.webUrl;
  const auth = await getAuth();
  document.getElementById('session').textContent = auth
    ? `Connecté : ${auth.user?.full_name || auth.user?.email || ''}`
    : 'Non connecté : la connexion se fait depuis le bouton de l’extension.';
  document.getElementById('logout').hidden = !auth;
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  let origin;
  try { origin = `${new URL(form.apiUrl.value.trim()).origin}/*`; } catch { status.textContent = 'Adresse invalide.'; return; }
  // La demande de permission doit partir du clic, avant toute attente
  const asked = browser.permissions.request({ origins: [origin] });
  asked.then(async (granted) => {
    if (!granted) { status.textContent = "Accès refusé : l'extension ne pourra pas joindre cette API."; return; }
    const previous = (await getSettings()).apiUrl;
    await saveSettings({ apiUrl: form.apiUrl.value, webUrl: form.webUrl.value });
    if (previous !== (await getSettings()).apiUrl) await browser.storage.local.remove('auth');
    status.textContent = 'Enregistré.';
    render();
  });
});

document.getElementById('logout').addEventListener('click', async () => {
  await logout();
  render();
});

render();
