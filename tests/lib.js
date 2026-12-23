// Outils communs aux tests de bout en bout : chemin de l'extension, identifiant, dossiers temporaires.
const path = require('path');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

/** Dossier de l'extension (racine du dépôt). */
const EXT = fs.realpathSync(path.resolve(__dirname, '..'));

/**
 * Identifiant de l'extension : Chrome le dérive de la « key » du manifeste (clé publique), sinon du chemin absolu
 * (SHA-256, 32 premiers chiffres hexadécimaux transposés en lettres a à p).
 */
const KEY = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')).key;
const ID = [...crypto.createHash('sha256').update(KEY ? Buffer.from(KEY, 'base64') : EXT).digest('hex').slice(0, 32)]
  .map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');

/** Fixtures (audio, documents, données de capacité, faux agent Copilot). */
const FIX = path.join(__dirname, 'fixtures');

/** Python de l'environnement de transcription locale (créé par `sh native/install.sh <id> --transcription`). */
const PYTHON = process.env.MIA_PYTHON || path.join(EXT, 'native', '.venv', 'bin', 'python');
const hasPython = () => fs.existsSync(PYTHON);

/** Nouveau dossier temporaire (profil de navigateur, lanceur…), supprimé avec le dossier système temporaire. */
const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `mia-${name}-`));

/** Chemin d'une capture d'écran (dans le dossier temporaire ; MIA_SHOTS pour les garder ailleurs). */
const shot = (name) => {
  const dir = process.env.MIA_SHOTS || path.join(os.tmpdir(), 'mia-shots');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
};

/** Certificat auto-signé pour les faux serveurs HTTPS (généré une fois par exécution, jamais versionné). */
let pems = null;
function certs() {
  if (pems) return pems;
  const dir = tmp('certs');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem'), '-days', '2', '-nodes', '-subj', '/CN=mia-test'], { stdio: 'ignore' });
  pems = { key: fs.readFileSync(path.join(dir, 'k.pem')), cert: fs.readFileSync(path.join(dir, 'c.pem')) };
  return pems;
}

/**
 * Horodatage « il y a ms millisecondes », ramené dans la journée en cours (la liste de l'enregistreur n'affiche que le
 * jour même) : juste après minuit, les dates restent aujourd'hui et gardent leur ordre.
 */
function todayAgo(ms) {
  const now = Date.now(); const start = new Date().setHours(0, 0, 0, 0);
  return now - ms >= start ? now - ms : start + Math.max(1, Math.round((now - start) * (1 - Math.min(ms, 86400000) / 86400000)));
}

/** Rend todayAgo disponible dans le service worker (pour les dates écrites depuis sw.evaluate). */
const withTodayAgo = (sw) => sw.evaluate(`globalThis.todayAgo = ${todayAgo.toString()}; true`);

/**
 * Affiche des vérifications comme console.log ('libellé', condition, '| autre libellé', condition…), et fait échouer le test
 * si l'une n'est pas remplie : false, null, undefined ou NaN. Les autres valeurs (texte, nombre, liste) ne sont
 * qu'affichées : ce qui compte s'écrit en condition. Au moins une condition par appel, sinon rien n'est vérifié.
 */
function verify(...args) {
  console.log(...args);
  const bad = (v) => v === false || v == null || Number.isNaN(v);
  const label = (i) => args.slice(0, i).reverse().find((v) => typeof v === 'string') || '';
  const failed = args.flatMap((v, i) => (bad(v) ? [`${args[0] === label(i) ? '' : `${args[0]} … `}${label(i)}`] : []));
  if (!args.some((v) => v === true || bad(v))) failed.push(`${args[0]} : aucune condition vérifiée`);
  for (const f of failed) console.error('ECHEC', f);
  if (failed.length) process.exitCode = 1;
}

/** Compare une valeur (texte, nombre, liste, objet) à celle attendue, ou un texte à une expression régulière ; l'écart est affiché. */
function same(label, value, expected) {
  const ok = expected instanceof RegExp ? expected.test(String(value)) : JSON.stringify(value) === JSON.stringify(expected);
  if (!ok) console.log(`${label}\n  reçu    : ${JSON.stringify(value)}\n  attendu : ${expected instanceof RegExp ? expected : JSON.stringify(expected)}`);
  verify(label, ok);
}

/**
 * Attend qu'une condition asynchrone (lecture de chrome.storage…) soit remplie dans la page ou le service worker. Remplace
 * `waitForFunction(async …)`, qui rend la main aussitôt : pour Playwright, une promesse est déjà une valeur vraie.
 */
async function waitFor(page, fn, arg, { timeout = 15000 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await page.evaluate(fn, arg).catch(() => null); // donnée pas encore écrite : on réessaie
    if (value) return value;
    if (Date.now() > end) throw new Error(`Délai dépassé (${timeout} ms) : ${String(fn).slice(0, 200)}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}

module.exports = { verify, same, waitFor, EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, todayAgo, withTodayAgo };
