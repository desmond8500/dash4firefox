// État d'une version sur addons.mozilla.org (API v5, jeton JWT des secrets AMO_JWT_ISSUER / AMO_JWT_SECRET).
//   node scripts/amo.mjs <version> <fichier .xpi de sortie>
// Écrit dans $GITHUB_OUTPUT : amo=none (jamais envoyée) | pending (en attente d'approbation) | signed (fichier téléchargé) | rejected
import { createHmac, randomUUID } from 'node:crypto';
import { appendFileSync, writeFileSync, readFileSync } from 'node:fs';

const [version, out] = process.argv.slice(2);
const { AMO_JWT_ISSUER: iss, AMO_JWT_SECRET: secret, GITHUB_OUTPUT } = process.env;
const guid = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8')).browser_specific_settings.gecko.id;
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
function jwt() {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss, jti: randomUUID(), iat: now, exp: now + 60 })}`;
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}
const get = (url) => fetch(url, { headers: { Authorization: `JWT ${jwt()}` } });
const output = (state) => {
  console.log(`AMO ${version} : ${state}`);
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `amo=${state}\n`);
};

const res = await get(`https://addons.mozilla.org/api/v5/addons/addon/${encodeURIComponent(guid)}/versions/?filter=all_with_unlisted&page_size=50`);
if (res.status === 404 || res.status === 401 || res.status === 403) { output('none'); process.exit(0); }
if (!res.ok) throw new Error(`AMO ${res.status} : ${await res.text()}`);
const found = (await res.json()).results.find((v) => v.version === version);
if (!found) { output('none'); process.exit(0); }
const file = found.file || {};
console.log(`Mozilla : fichier ${file.status || '?'}, canal ${found.channel || '?'}, créé ${file.created || found.created || '?'}${found.is_disabled ? ', désactivée' : ''}`);
if (file.status === 'public' && file.url) {
  const dl = await get(file.url);
  if (!dl.ok) throw new Error(`Téléchargement ${dl.status}`);
  writeFileSync(out, Buffer.from(await dl.arrayBuffer()));
  output('signed');
} else if (file.status === 'disabled') {
  output('rejected');
} else {
  output('pending');
}
