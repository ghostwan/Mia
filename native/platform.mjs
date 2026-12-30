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

// ---------- Codespace réveillé sans éditeur : ni jeton GitHub ni secrets dans l'environnement ----------
const SHARED = '/workspaces/.codespaces/shared';
const isGitHubToken = (v) => /^(gh[a-z]|github_pat)_\w+$/.test(v);
const fromBase64 = (v) => Buffer.from(v, 'base64').toString('utf8').trim();
/** Variables déposées par GitHub dans un fichier du Codespace ; le jeton dit si les valeurs y sont en clair ou en base64. */
function codespaceFile(file) {
  const vars = {};
  try { for (const m of readFileSync(file, 'utf8').matchAll(/^(?:export\s+)?([A-Za-z_]\w*)=["']?(.*?)["']?\s*$/gm)) vars[m[1]] = m[2]; } catch { return {}; }
  if (isGitHubToken(vars.GITHUB_TOKEN || '')) return vars;
  if (!isGitHubToken(fromBase64(vars.GITHUB_TOKEN || ''))) return {};
  return Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, fromBase64(v)]));
}
/**
 * Dans un terminal, le Codespace donne son jeton GitHub (c'est lui qui connecte la CLI Copilot) et les secrets de
 * l'utilisateur. Lancée à l'allumage, Mia ne les a pas : ils sont lus là où GitHub les dépose, à chaque lancement
 * d'agent car le jeton est renouvelé. Rien n'est recopié ailleurs ; une variable déjà présente est gardée.
 */
export function codespaceEnv(env = process.env, dir = SHARED) {
  if (env.CODESPACES !== 'true' || env.GITHUB_TOKEN) return env;
  const secrets = codespaceFile(path.posix.join(dir, '.env-secrets'));
  const token = secrets.GITHUB_TOKEN || codespaceFile(path.posix.join(dir, '.env')).GITHUB_TOKEN;
  return { ...secrets, ...(token ? { GITHUB_TOKEN: token } : {}), ...env };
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


// ---------- Terminal ----------
const POSIX_SHELLS = /^(sh|bash|zsh|dash|ksh)$/;

/**
 * Script « askpass » donné à sudo (SUDO_ASKPASS) : une commande lancée depuis Mia n'a pas de terminal où taper le
 * mot de passe ; sudo appelle alors ce script, qui ouvre une fenêtre du système et rend le mot de passe sur sa
 * sortie. La fenêtre rappelle la commande (MIA_SUDO_COMMAND). Le mot de passe va de la fenêtre à sudo : il ne passe
 * ni par l'hôte, ni par Mia. Annuler = sudo échoue. Sert de repli : avec Touch ID pour sudo (pam_tid), il n'est pas
 * appelé. macOS : osascript ; Linux : zenity, kdialog ou ssh-askpass s'il y en a un. Windows : pas de sudo ('').
 */
/**
 * Variables à ajouter à une commande pour que sudo se serve du script askpass `file`. Sans terminal, sudo n'y
 * recourt que si DISPLAY existe (vérifié avec sudo 1.9.15) : sur macOS, où elle manque d'ordinaire, on la pose ;
 * sous Linux, son absence veut dire qu'il n'y a pas d'écran où ouvrir une fenêtre, donc rien n'est changé (une
 * DISPLAY inventée ferait échouer d'autres programmes). Un askpass déjà réglé par l'utilisateur est gardé.
 */
export function askpassEnv(env, { file, command = '', platform = process.platform } = {}) {
  if (!file || isWin(platform) || env.SUDO_ASKPASS) return {};
  if (platform !== 'darwin' && !env.DISPLAY) return {};
  return { SUDO_ASKPASS: file, MIA_SUDO_COMMAND: String(command).trim().slice(0, 400), ...(env.DISPLAY ? {} : { DISPLAY: ':0' }) };
}

export function askpassScript(platform = process.platform) {
  if (isWin(platform)) return '';
  const head = '#!/bin/sh\n# Écrit par Mia (native/platform.mjs) : mot de passe demandé par sudo pour une commande lancée depuis le chat.\n';
  if (platform === 'darwin') {
    return `${head}exec /usr/bin/osascript - "$1" "$MIA_SUDO_COMMAND" <<'MIA_ASKPASS'
on run argv
  set msg to "Une commande lancée depuis Mia demande les droits d’administrateur."
  if (item 2 of argv) is not "" then set msg to msg & return & return & (item 2 of argv)
  set msg to msg & return & return & (item 1 of argv)
  set r to display dialog msg default answer "" with hidden answer with title "Mia" buttons {"Annuler", "OK"} default button "OK" cancel button "Annuler" with icon caution
  return text returned of r
end run
MIA_ASKPASS
`;
  }
  return `${head}msg="Une commande lancée depuis Mia demande les droits d’administrateur."
[ -n "$MIA_SUDO_COMMAND" ] && msg="$msg

$MIA_SUDO_COMMAND"
msg="$msg

$1"
if command -v zenity >/dev/null 2>&1; then exec zenity --entry --hide-text --title="Mia" --text="$msg"; fi
if command -v kdialog >/dev/null 2>&1; then exec kdialog --title "Mia" --password "$msg"; fi
if command -v ssh-askpass >/dev/null 2>&1; then exec ssh-askpass "$msg"; fi
echo "Mia : aucune fenêtre de saisie disponible pour le mot de passe (zenity, kdialog ou ssh-askpass)." >&2
exit 1
`;
}

/**
 * Garder l'entrée d'une commande ouverte, pour que l'utilisateur puisse y répondre ? Non pour rg, ag et ack : sans
 * terminal, une entrée ouverte leur fait chercher dans ce qu'on leur tape au lieu du dossier, et attendre sans fin.
 */
export const termTakesInput = (command) => !/(?:^|[\s;&|(`/])(?:rg|ag|ack)(?=\s|$)/.test(String(command));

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
