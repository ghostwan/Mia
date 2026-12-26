// Différences entre systèmes pour l'hôte natif (macOS, Linux, Windows) : PATH, recherche des exécutables,
// lancement des programmes. Fonctions pures (système et variables passés en paramètre) pour être testées
// partout, y compris le cas Windows depuis macOS ou Linux.
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const isWin = (platform) => platform === 'win32';
const lib = (platform) => (isWin(platform) ? path.win32 : path.posix);

/** Nom de la variable PATH (« Path » sous Windows, où la casse varie). */
export function pathKey(env, platform = process.platform) {
  if (!isWin(platform)) return 'PATH';
  return Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'Path';
}

/** Dossiers d'installation usuels absents du PATH minimal donné par le navigateur. */
export function extraDirs(platform = process.platform, env = process.env, home = homedir()) {
  if (isWin(platform)) {
    const j = path.win32.join;
    return [
      env.APPDATA && j(env.APPDATA, 'npm'), // npm install -g
      j(home, '.local', 'bin'), // Claude Code (installateur natif)
      env.LOCALAPPDATA && j(env.LOCALAPPDATA, 'Mia', 'outils', 'bin'), // outils de Mia
      env.LOCALAPPDATA && j(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'),
      env.ProgramFiles && j(env.ProgramFiles, 'nodejs'),
      env.ProgramFiles && j(env.ProgramFiles, 'Git', 'cmd'),
    ].filter(Boolean);
  }
  return ['/opt/homebrew/bin', '/usr/local/bin', path.posix.join(home, '.local/bin'), path.posix.join(home, '.npm-global/bin')];
}

/** Environnement des programmes lancés : PATH complété, sans doublon de la variable sous Windows. */
export function withPath(env = process.env, platform = process.platform, home = homedir()) {
  const key = pathKey(env, platform);
  const sep = isWin(platform) ? ';' : ':';
  const out = { ...env, [key]: [env[key], ...extraDirs(platform, env, home)].filter(Boolean).join(sep) };
  return { env: out, dirs: out[key].split(sep).filter(Boolean) };
}

const isFile = (f) => { try { return statSync(f).isFile(); } catch { return false; } };

/** Cherche un exécutable dans des dossiers ; sous Windows, avec les extensions de PATHEXT (.exe, .cmd…). */
export function findExe(name, dirs, platform = process.platform, env = process.env, exists = isFile) {
  const exts = isWin(platform) && !/\.[a-z0-9]+$/i.test(name)
    ? (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((e) => e.toLowerCase())
    : [''];
  for (const d of dirs) for (const e of exts) {
    const f = lib(platform).join(d, name + e);
    if (exists(f)) return f;
  }
  return '';
}

/** Script JavaScript lancé par un raccourci npm (.cmd) : « "%dp0%\node_modules\…\index.js" %* ». */
export function shimTarget(file, read = (f) => readFileSync(f, 'utf8')) {
  try {
    const m = /"%~?dp0%?\\([^"%]+\.[cm]?js)"/i.exec(read(file));
    return m ? path.win32.join(path.win32.dirname(file), m[1]) : '';
  } catch { return ''; }
}

/** Argument sûr pour cmd.exe (lancement d'un .cmd ou .bat sans raccourci npm reconnu). */
export function cmdQuote(arg) {
  const s = String(arg);
  return /^[\w.,:=@+\\/-]+$/.test(s) ? s : `"${s.replace(/"/g, '""')}"`;
}

/**
 * Commande à lancer pour un programme : un script .js/.mjs est lancé par le Node de l'hôte (la CLI Copilot
 * installée par les outils de Mia sous Windows) ; sous Windows, un raccourci npm (.cmd) est remplacé par son
 * script (Node refuse de lancer un .cmd sans shell), sinon le .cmd passe par cmd.exe avec ses arguments protégés.
 * @returns {{ command: string, args: string[], shell: boolean }}
 */
export function launchSpec(command, args, { platform = process.platform, dirs = [], env = process.env, node = process.execPath, read, exists } = {}) {
  if (/\.[cm]?js$/i.test(command)) return { command: node, args: [command, ...args], shell: false };
  if (!isWin(platform)) return { command, args, shell: false };
  const full = /[\\/]/.test(command) ? command : findExe(command, dirs, platform, env, exists) || command;
  if (/\.(cmd|bat)$/i.test(full)) {
    const js = shimTarget(full, read);
    if (js) return { command: node, args: [js, ...args], shell: false };
    return { command: cmdQuote(full), args: args.map(cmdQuote), shell: true };
  }
  return { command: full, args, shell: false };
}


// ---------- Variables d'environnement des skills ----------
// Chrome lance l'hôte avec un environnement minimal (launchd sous macOS) : une variable exportée dans ~/.zshrc ou
// ~/.zprofile n'y est pas. On lit celui d'un shell de connexion interactif, comme un terminal.
const ENV_MARK = '__MIA_ENV__';
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/** Commande qui affiche, après un repère (les fichiers de démarrage peuvent écrire avant), l'environnement en JSON. */
export function shellEnvCommand(shell, node) {
  const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
  return { command: shell, args: ['-ilc', `printf '%s' ${ENV_MARK}; ${q(node)} -e 'process.stdout.write(JSON.stringify(process.env))'`] };
}

/** Sortie de shellEnvCommand → { NOM: valeur } (vide si illisible). */
export function parseShellEnv(out = '') {
  const at = String(out).lastIndexOf(ENV_MARK);
  if (at < 0) return {};
  try { const env = JSON.parse(String(out).slice(at + ENV_MARK.length).trim()); return env && typeof env === 'object' ? env : {}; } catch { return {}; }
}

/**
 * Environnement de l'agent : `base` (hôte), complété pour chaque nom demandé par la valeur du shell de connexion,
 * puis par celle saisie dans Mia. Une variable déjà définie sur l'ordinateur l'emporte toujours.
 * @returns {{ env: object, fromShell: string[], fromMia: string[] }}
 */
export function agentEnv(base, { names = [], shell = {}, mia = {} } = {}) {
  const env = { ...base };
  const fromShell = []; const fromMia = [];
  const wanted = [...new Set([...names, ...Object.keys(mia || {})])].filter((n) => ENV_NAME.test(n));
  for (const name of wanted) {
    if (env[name]) continue;
    if (shell[name]) { env[name] = shell[name]; fromShell.push(name); }
    else if (typeof mia[name] === 'string' && mia[name]) { env[name] = mia[name]; fromMia.push(name); }
  }
  return { env, fromShell, fromMia };
}


// ---------- Terminal (expérimental) ----------
const POSIX_SHELLS = /^(sh|bash|zsh|dash|ksh)$/;

/**
 * Lancement d'une commande de terminal tapée par l'utilisateur dans Mia. macOS et Linux : par son shell (ou /bin/sh
 * si ce n'est pas un shell POSIX), le dossier courant à la fin étant écrit sur le descripteur 3 (« cd » suivi d'une
 * commande à l'autre). Windows : par cmd.exe, sans suivi du dossier.
 * @returns {{ command: string, args: string[], shell: boolean, tracksDir: boolean }}
 */
export function termSpec(command, { platform = process.platform, env = process.env } = {}) {
  const text = String(command);
  if (isWin(platform)) return { command: text, args: [], shell: true, tracksDir: false };
  const wanted = env.SHELL || '';
  const shell = POSIX_SHELLS.test(path.posix.basename(wanted)) ? wanted : '/bin/sh';
  return { command: shell, args: ['-c', `${text}\n__mia_code=$?; pwd >&3 2>/dev/null; exit $__mia_code`], shell: false, tracksDir: true };
}
