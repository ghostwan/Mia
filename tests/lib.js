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

/** Dossier de Mia Lite, seconde extension du dépôt, et son identifiant. */
const LITE = path.join(EXT, 'mia-lite');
const LITE_ID = [...crypto.createHash('sha256').update(LITE).digest('hex').slice(0, 32)]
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

module.exports = { EXT, ID, LITE, LITE_ID, FIX, PYTHON, hasPython, tmp, shot, certs, todayAgo, withTodayAgo };
