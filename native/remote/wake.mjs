// Mia à distance — page de réveil (wake.html), que sw.js garde sur le téléphone et montre quand la machine dort.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const HERE = import.meta.dirname || path.dirname(new URL(import.meta.url).pathname);
const read = (f, enc) => readFileSync(path.join(HERE, f), enc);

// Jeton GitHub saisi dans cette page : elle ne peut parler qu'à Mia et à l'API de GitHub.
export const WAKE_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; manifest-src 'self'; connect-src 'self' https://api.github.com; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

/** Nom du Codespace, s'il est sur github.com (une instance ghe.com a une autre API : la page attend seulement). */
export function codespaceName(env = process.env) {
  const name = env.CODESPACE_NAME || '';
  return env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN === 'app.github.dev' && /^[\w-]+$/.test(name) ? name : '';
}
export function wakePage(env = process.env) {
  return read('wake.html', 'utf8')
    .replace('__ICON__', () => `data:image/png;base64,${read('icon-192.png', 'base64')}`)
    .replace('__CODESPACE__', () => JSON.stringify(codespaceName(env)));
}
/** Le service worker porte l'empreinte de la page : elle change, le téléphone la reprend. */
export function workerSource(env = process.env) {
  return `${read('sw.js', 'utf8')}\n// page de réveil : ${createHash('sha1').update(wakePage(env)).digest('hex').slice(0, 12)}\n`;
}
