// Développer avec Mia (lib/code.js) : dépôts git de l'utilisateur, lus et modifiés par l'hôte natif. Trouver, ouvrir (git fetch et état),
// mettre à jour, cloner, changer l'adresse distante, chercher, lire, historique, vérifier le poste, écrire un fichier.
//
// C'est l'extension qui décide des dépôts ouverts et qui fait valider chaque écriture ; ici, rien ne sort du dépôt donné, `.git` ne
// s'écrit pas, les fichiers de secrets et ceux que git ignore ne se lisent pas, et un fichier changé depuis sa lecture n'est pas écrasé.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const FILE_MAX = 400_000;   // un message vers l'extension fait 1 Mo au plus
const OUT_MAX = 60_000;
const NET_MS = 60_000;
const PLACE_MS = 15_000; // état des lieux : l'utilisateur attend sa réponse
const CLONE_MS = 15 * 60_000;
const SEP = '\x1f';
const REMOTE = /^(https?:\/\/|ssh:\/\/|git@[\w.-]+:|file:\/\/)[^\s]+$/;
const SKIP = new Set(['node_modules', 'build', 'dist', 'out', 'target', 'Library', 'Applications', 'Pictures', 'Movies', 'Music']);
const RULES = ['AGENTS.md', 'CLAUDE.md', '.github/copilot-instructions.md'];

const expand = (p) => (/^~(?=$|[\\/])/.test(p) ? join(homedir(), p.slice(1)) : p);
const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}\n[… raccourci]` : s);
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
/** Adresse distante sans identifiants (« https://jeton@… »). */
export const cleanUrl = (url) => String(url || '').trim().replace(/^(https?:\/\/)[^/@]*@/, '$1');
/** Même dépôt, quelle que soit l'écriture de l'adresse (https, ssh, avec ou sans .git). */
export const sameRemote = (a, b) => {
  const key = (u) => cleanUrl(u).replace(/^ssh:\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\//, '$1/').replace(/^[\w.-]+@([\w.-]+):/, '$1/').replace(/^https?:\/\//, '').replace(/\/+$/, '').replace(/\.git$/, '').toLowerCase();
  return !!a && !!b && key(a) === key(b);
};

export function git(cwd, args, { env = process.env, timeout = 0 } = {}) {
  return new Promise((done) => {
    const p = spawn('git', [...(cwd ? ['-C', cwd] : []), ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...(timeout ? { timeout } : {}), env: { ...env, GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat', LC_ALL: 'C' } });
    const chunks = []; let size = 0; let err = '';
    p.stdout.on('data', (d) => { if (size < 20_000_000) chunks.push(d); size += d.length; });
    p.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-4000); });
    p.on('error', (e) => done({ code: -1, out: '', err: e.code === 'ENOENT' ? 'git est introuvable sur cet ordinateur.' : e.message }));
    p.on('close', (code, signal) => done({ code: signal ? -1 : code, out: Buffer.concat(chunks).toString('utf8'), err: signal ? 'pas de réponse à temps.' : err.trim() }));
  });
}
export const line = async (dir, args) => { const r = await git(dir, args); return r.code === 0 ? r.out.trim() : ''; };
/** Message d'erreur de git, sans identifiants. */
export const why = (r) => (r.err || r.out || 'raison inconnue').replace(/(https?:\/\/)[^/@\s]*@/g, '$1').trim().slice(-500) + whyKey(r.err || r.out || '');
/** Clé d'un serveur SSH refusée : inconnue (à vérifier, puis accepter) ou changée (jamais contournée). */
export const whyKey = (out) => (/REMOTE HOST IDENTIFICATION HAS CHANGED/.test(out) ? "\nLa clé de ce serveur n'est plus celle que cet ordinateur connaît : serveur réinstallé, ou interception. Ne contourne pas : l'utilisateur doit demander à l'équipe qui gère ce serveur."
  : /Host key verification failed/.test(out) ? "\nCet ordinateur n'a jamais accepté la clé SSH de ce serveur. Propose code_trust_host avec cette adresse : l'utilisateur compare l'empreinte, puis réessaie." : '');

/** Racine d'un dépôt (dossier donné, ou un de ses sous-dossiers). */
export async function rootOf(dir) {
  const wanted = expand(String(dir || '').trim());
  if (!wanted || !isAbsolute(wanted)) throw new Error(`« ${dir || ''} » n'est pas un chemin complet.`);
  if (!existsSync(wanted)) throw new Error(`Le dossier ${wanted} n'existe pas sur cet ordinateur.`);
  const r = await git(wanted, ['rev-parse', '--show-toplevel']);
  if (r.code !== 0) throw new Error(/not a git repository/.test(r.err) ? `${wanted} n'est pas un dépôt git.` : `Dépôt illisible : ${why(r)}`);
  return realpathSync(r.out.trim());
}

// ---------- Chemins ----------

/** Fichier qui contient d'ordinaire des secrets : ni lu, ni cherché, ni écrit. */
export const isSecret = (path) => {
  const name = String(path).split(/[\\/]/).pop().toLowerCase();
  if (/^\.env(\.(example|sample|template|dist))$/.test(name)) return false;
  return /^(\.env(\..*)?|local\.properties|\.netrc|\.npmrc|\.pypirc|\.git-credentials|id_(rsa|dsa|ecdsa|ed25519)|(keystore|signing|secrets?|credentials)\.(properties|json|ya?ml|toml)|.*\.(jks|keystore|p12|pfx|pem|key))$/.test(name);
};
const inside = (root, full) => { const r = relative(root, full); return r === '' || (r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r)); };

/** Chemin réel d'un fichier du dépôt, liens symboliques suivis ; lève si l'on en sort ou si le fichier n'est pas à montrer. */
export async function fileIn(root, path) {
  const rel = String(path || '').replace(/^\.\//, '');
  if (!rel || isAbsolute(rel) || /[\0\n]/.test(rel)) throw new Error('Donne le chemin du fichier dans le dépôt.');
  const full = resolve(root, rel);
  // Le plus proche dossier qui existe, une fois ses liens suivis : un lien ne mène pas hors du dépôt.
  let base = full; const rest = [];
  while (!existsSync(base)) { rest.unshift(basename(base)); base = dirname(base); }
  const real = join(realpathSync(base), ...rest);
  if (!inside(root, full) || !inside(root, real)) throw new Error(`${rel} est hors du dépôt.`);
  for (const p of [full, real]) if (relative(root, p).split(sep).some((s) => s.toLowerCase() === '.git')) throw new Error('Les fichiers internes de git ne se lisent ni ne se modifient.');
  if (isSecret(full) || isSecret(real)) throw new Error(`${rel} contient d'ordinaire des secrets : Mia ne l'ouvre pas.`);
  if ((await git(root, ['check-ignore', '-q', '--', relative(root, full)])).code === 0) throw new Error(`${rel} est ignoré par git (fichier généré ou propre à cet ordinateur) : Mia ne l'ouvre pas.`);
  return { full: real, rel: relative(root, full).split(sep).join('/') };
}
/** Sous-dossier ou fichier servant de filtre à git ('' : tout le dépôt). */
const scope = (path) => {
  const p = String(path || '').trim().replace(/^\.\//, '').replace(/\/+$/, '');
  if (!p || p === '.') return [];
  if (isAbsolute(p) || p.split(/[\\/]/).includes('..')) throw new Error(`${p} est hors du dépôt.`);
  return [`:(literal)${p}`];
};
// Secrets écartés de ce que git affiche (historique, différences).
const NO_SECRETS = [...['keystore', 'signing', 'secret', 'secrets', 'credentials'].flatMap((n) => ['properties', 'json', 'yml', 'yaml', 'toml'].map((e) => `${n}.${e}`)), '.env', '.env.*', 'local.properties', '.netrc', '.npmrc', '.pypirc', '.git-credentials', 'id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519', '*.jks', '*.keystore', '*.p12', '*.pfx', '*.pem', '*.key']
  .map((g) => `:(exclude,glob,icase)**/${g}`);

// ---------- Trouver, ouvrir, mettre à jour ----------

/** Dépôts git sous un dossier, 4 niveaux au plus ; `query` : une partie du nom. */
function findRepos({ root, query = '' }) {
  const top = expand(String(root || '').trim());
  if (top && (!isAbsolute(top) || !existsSync(top))) throw new Error(`Dossier des projets introuvable : ${root}.`);
  const q = query.toLowerCase(); const found = []; let seen = 0;
  const walk = (dir, depth) => {
    if (found.length >= 400 || ++seen > 15000) return;
    let entries; try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (entries.some((e) => e.name === '.git')) { found.push(dir); return; }
    if (depth >= 4) return;
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name)) walk(join(dir, e.name), depth + 1);
  };
  if (top) walk(realpathSync(top), 0);
  // Dossier des projets non réglé : le dossier personnel, sans ceux dont macOS protège l'accès (il afficherait une demande).
  else { const home = realpathSync(homedir()); for (const e of readdirSync(home, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name) && !/^(Documents|Desktop|Downloads|Public)$|Drive|Dropbox/i.test(e.name)) walk(join(home, e.name), 1); }
  const hit = found.filter((d) => basename(d).toLowerCase().includes(q));
  const exact = hit.filter((d) => basename(d).toLowerCase() === q);
  return { repos: (exact.length ? exact : hit).slice(0, 40).map((dir) => ({ dir, name: basename(dir) })), total: found.length };
}

/** Branche principale, d'après le dépôt distant, sinon main ou master ; '' si inconnue. */
export async function mainOf(dir) {
  const known = (await line(dir, ['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD'])).replace(/^origin\//, ''); if (known) return known;
  for (const b of ['main', 'master', 'develop']) if (await line(dir, ['rev-parse', '-q', '--verify', `refs/remotes/origin/${b}`]) || await line(dir, ['rev-parse', '-q', '--verify', `refs/heads/${b}`])) return b;
  return '';
}

/** Où en est le dépôt, sans rien demander au réseau. */
async function stateOf(dir) {
  const branch = await line(dir, ['symbolic-ref', '--short', '-q', 'HEAD']);
  const upstream = await line(dir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
  const main = await line(dir, ['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD']);
  const count = async (ref) => { const [ahead, behind] = (await line(dir, ['rev-list', '--left-right', '--count', `HEAD...${ref}`])).split(/\s+/).map(Number); return { ahead: ahead || 0, behind: behind || 0 }; };
  const status = (await git(dir, ['status', '--porcelain', '-z'])).out.split('\0').filter(Boolean);
  const dirty = [];
  for (let i = 0; i < status.length; i++) { dirty.push(`${status[i].slice(0, 2).trim()} ${status[i].slice(3)}`); if (/^[RC]/.test(status[i])) i++; } // renommage : l'ancien nom suit
  return {
    dir, name: basename(dir), url: cleanUrl(await line(dir, ['remote', 'get-url', 'origin'])),
    branch, head: await line(dir, ['rev-parse', '--short', 'HEAD']), upstream, ...(upstream ? await count(upstream) : {}),
    ...(main && main !== upstream ? { main, mainBehind: (await count(main)).behind } : {}),
    dirty: dirty.slice(0, 30), dirtyCount: dirty.length,
    author: [await line(dir, ['config', 'user.name']), await line(dir, ['config', 'user.email'])].filter(Boolean).join(' · '),
    commits: (await line(dir, ['log', '-8', '--format=%h %ad %an : %s', '--date=short'])).split('\n').filter(Boolean),
  };
}
async function fetchRemote(dir, env, timeout = NET_MS) {
  if (!await line(dir, ['remote'])) return { ok: true, none: true };
  const r = await git(dir, ['fetch', '-q', 'origin'], { env, timeout });
  return r.code === 0 ? { ok: true } : { ok: false, error: why(r) };
}
/** Consignes du dépôt pour les agents (AGENTS.md…), sans doublon : l'un est souvent un lien vers l'autre. */
function rulesOf(dir) {
  const seen = new Set(); const out = [];
  for (const file of RULES) {
    try {
      const real = realpathSync(join(dir, file));
      if (!inside(dir, real) || isSecret(real) || seen.has(real)) continue;
      seen.add(real); out.push({ file, text: clip(readFileSync(real, 'utf8').trim(), 12000) });
    } catch { /* absent */ }
  }
  return out;
}
/** Skills rangés dans le dépôt : chemin et en-tête. Ce que git ignore n'en est pas. */
async function skillsOf(dir) {
  const r = await git(dir, ['ls-files', '-co', '--exclude-standard', '-z', '--', '.github/skills', '.claude/skills', '.agents/skills']); const out = [];
  for (const path of [...new Set(r.out.split('\0'))].filter((p) => /^\.(github|claude|agents)\/skills\/[^/]+\/SKILL\.md$/i.test(p)).sort().slice(0, 40)) {
    try { const real = realpathSync(join(dir, path)); if (inside(dir, real)) out.push({ path, head: readFileSync(real, 'utf8').slice(0, 2500) }); } catch { /* retiré du disque */ }
  }
  return out;
}
async function open(req, env) {
  const dir = await rootOf(req.dir);
  const remote = await fetchRemote(dir, env);
  return { ...await stateOf(dir), remote, rules: rulesOf(dir), skills: await skillsOf(dir) };
}

/**
 * Où en est un dépôt, pour comparer deux ordinateurs (lib/codeplace.js). `head`, `branch` : ce qu'avait l'autre ; `seen` : ce qui
 * s'en trouve ici. Avec `fetch`, l'état distant est récupéré d'abord ; les fichiers ne bougent jamais.
 */
async function place(req, env) {
  const dir = await rootOf(req.dir);
  const remote = req.fetch ? await fetchRemote(dir, env, PLACE_MS) : undefined;
  const has = async (ref) => !!await line(dir, ['rev-parse', '-q', '--verify', `${ref}^{commit}`]);
  const head = /^[0-9a-f]{7,64}$/.test(req.head || '') ? req.head : ''; const branch = String(req.branch || '');
  const commit = !!head && await has(head);
  return { ...await stateOf(dir), full: await line(dir, ['rev-parse', 'HEAD']), ...(remote ? { remote } : {}),
    seen: { commit, inHead: commit && (await git(dir, ['merge-base', '--is-ancestor', head, 'HEAD'])).code === 0, local: !!branch && await has(`refs/heads/${branch}`), distant: !!branch && await has(`refs/remotes/origin/${branch}`) } };
}

async function update(req, env) {
  const dir = await rootOf(req.dir);
  const remote = await fetchRemote(dir, env);
  if (!remote.ok) throw new Error(`Dépôt distant injoignable : ${remote.error}`);
  const s = await stateOf(dir);
  if (!s.branch) throw new Error("Aucune branche n'est ouverte (HEAD détachée) : rien à mettre à jour.");
  if (!s.upstream) throw new Error(`La branche « ${s.branch} » ne suit aucune branche distante.`);
  if (!s.behind) return { ...s, updated: 0 };
  // Travail en cours : jamais fusionné, mis de côté ni écrasé.
  const tracked = s.dirtyCount && (await git(dir, ['status', '--porcelain', '--untracked-files=no'])).out.trim();
  if (tracked) throw new Error(`${s.dirtyCount} fichier(s) modifié(s) et pas encore enregistré(s) dans ${dir} : rien n'a été touché. À enregistrer ou à mettre de côté d'abord.`);
  if (s.ahead) throw new Error(`« ${s.branch} » a ${s.ahead} commit(s) pas encore envoyé(s) et ${s.behind} à récupérer : à fusionner à la main, rien n'a été touché.`);
  const r = await git(dir, ['merge', '-q', '--ff-only', '@{u}'], { env, timeout: 5 * NET_MS });
  if (r.code !== 0) throw new Error(`Mise à jour impossible : ${why(r)}`);
  return { ...await stateOf(dir), updated: s.behind, from: s.head };
}

async function clone(req, env) {
  const url = String(req.url || '').trim(); const dest = expand(String(req.dest || '').trim());
  if (!REMOTE.test(url)) throw new Error(`Adresse de dépôt invalide : ${cleanUrl(url)}`);
  if (!isAbsolute(dest)) throw new Error('Dossier des projets non réglé.');
  if (existsSync(dest)) throw new Error(`${dest} existe déjà.`);
  mkdirSync(dirname(dest), { recursive: true });
  const r = await git('', ['clone', '-q', '--', url, dest], { env, timeout: CLONE_MS });
  if (r.code !== 0) throw new Error(`Clonage impossible : ${why(r)}`);
  return open({ dir: dest }, env);
}

async function setRemote(req, env) {
  const dir = await rootOf(req.dir); const url = String(req.url || '').trim();
  if (!REMOTE.test(url)) throw new Error(`Adresse de dépôt invalide : ${cleanUrl(url)}`);
  // Essayée d'abord : une adresse qui ne répond pas ne remplace pas l'actuelle.
  const tried = await git(dir, ['ls-remote', '-q', '--heads', '--', url], { env, timeout: NET_MS });
  if (tried.code !== 0) throw new Error(`Cette adresse ne répond pas, l'ancienne est gardée : ${why(tried)}`);
  const old = await line(dir, ['remote', 'get-url', 'origin']);
  const r = await git(dir, ['remote', old ? 'set-url' : 'add', 'origin', url]);
  if (r.code !== 0) throw new Error(`Adresse non changée : ${why(r)}`);
  return { ...await open({ dir }, env), old: cleanUrl(old) };
}

// ---------- Clé d'un serveur SSH ----------

const exec = (cmd, args, { env, input = '', timeout = 20_000 } = {}) => new Promise((done) => {
  const p = spawn(cmd, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], timeout, env: { ...env, LC_ALL: 'C' } }); let out = ''; let err = '';
  p.stdout.setEncoding('utf8').on('data', (d) => { out += d; }); p.stderr.setEncoding('utf8').on('data', (d) => { err += d; }); p.stdin.on('error', () => {}); p.stdin.end(input);
  p.on('error', (e) => done({ code: -1, out: '', err: e.message })); p.on('close', (code) => done({ code: code ?? -1, out, err }));
});
/** Empreintes que présente un serveur, sans rien enregistrer. `lines` : ce qui irait dans known_hosts. */
async function hostKey(req, env) {
  const m = /^(?:ssh:\/\/(?:[^@/]*@)?([^/:]+)(?::(\d+))?\/|[\w.-]+@([\w.-]+):)/.exec(String(req.url || '').trim()); const asked = m?.[1] || m?.[3] || '';
  if (!/^[A-Za-z0-9][\w.-]*$/.test(asked)) throw new Error('Adresse SSH attendue (git@serveur:… ou ssh://…).');
  const conf = (await exec('ssh', ['-G', ...(m[2] ? ['-p', m[2]] : []), asked], { env })).out; const read = (k) => new RegExp(`^${k} (.+)$`, 'm').exec(conf)?.[1]?.trim() || '';
  const host = read('hostname') || asked; const port = read('port') || m[2] || '22'; const name = port === '22' ? host : `[${host}]:${port}`;
  if (!/^[A-Za-z0-9][\w.-]*$/.test(host) || !/^\d+$/.test(port)) throw new Error('Configuration SSH de ce serveur illisible.');
  if ((await exec('ssh-keygen', ['-F', name], { env })).code === 0) return { host, port, known: true, keys: [], lines: [] };
  const scan = await exec('ssh-keyscan', ['-T', '10', '-p', port, '-t', 'ed25519,ecdsa,rsa', host], { env });
  const lines = scan.out.split(/\r?\n/).filter((l) => /^\S+ (ssh-|ecdsa-)\S+ [A-Za-z0-9+/=]+$/.test(l)).sort();
  if (!lines.length) throw new Error(`Le serveur ${host} ne présente pas de clé SSH${read('proxyjump') || read('proxycommand') ? ' (passerelle SSH configurée : à faire dans un terminal, « ssh -T git@' + asked + ' »)' : ' : VPN coupé, ou port fermé'}.${scan.err.trim() ? ` ${scan.err.trim().slice(-200)}` : ''}`);
  const keys = (await exec('ssh-keygen', ['-lf', '-'], { env, input: `${lines.join('\n')}\n` })).out.split(/\r?\n/).map((l) => /^\d+ (SHA256:\S+) .*\((\w[\w-]*)\)$/.exec(l.trim())).filter(Boolean).map((x) => `${x[2]} ${x[1]}`);
  if (keys.length !== lines.length) throw new Error('Empreintes illisibles.');
  return { host, port, keys, lines };
}
/** Enregistre les clés que l'utilisateur a vérifiées : redemandées au serveur, et refusées si elles ont changé depuis la carte. */
async function trustHost(req, env) {
  const now = await hostKey(req, env); if (now.known) return now;
  if (JSON.stringify(now.keys) !== JSON.stringify(req.keys)) throw new Error('le serveur ne présente plus les mêmes clés que sur la carte : rien n’a été enregistré.');
  const file = join(homedir(), '.ssh', 'known_hosts'); mkdirSync(dirname(file), { recursive: true, mode: 0o700 }); let old = ''; try { old = readFileSync(file, 'utf8'); } catch { /* premier serveur */ }
  appendFileSync(file, `${old && !old.endsWith('\n') ? '\n' : ''}${now.lines.join('\n')}\n`, { mode: 0o600 }); return now;
}

// ---------- Lire, chercher, historique ----------

async function read(req) {
  const root = await rootOf(req.dir); const { full, rel } = await fileIn(root, req.path);
  if (!existsSync(full)) { if (req.maybe) return { path: rel, missing: true }; throw new Error(`${rel} n'existe pas dans ce dépôt.`); }
  if (statSync(full).isDirectory()) throw new Error(`${rel} est un dossier : utilise code_files.`);
  if (statSync(full).size > FILE_MAX) throw new Error(`${rel} est trop gros (plus de 400 Ko).`);
  const buf = readFileSync(full);
  if (buf.includes(0)) throw new Error(`${rel} n'est pas un fichier texte.`);
  const text = buf.toString('utf8');
  // Autre encodage que l'UTF-8 : lisible, mais le réécrire l'abîmerait.
  return { path: rel, text, sha: sha(buf), ...(Buffer.from(text, 'utf8').equals(buf) ? {} : { locked: true }) };
}

async function files(req) {
  const root = await rootOf(req.dir); const q = String(req.query || '').toLowerCase();
  const r = await git(root, ['ls-files', '-co', '--exclude-standard', '-z', '--', ...scope(req.path)]);
  if (r.code !== 0) throw new Error(why(r));
  const all = [...new Set(r.out.split('\0'))].filter((f) => f && !isSecret(f) && (!q || f.toLowerCase().includes(q)));
  return { files: all.slice(0, 5000), total: all.length };
}

async function grep(req) {
  const root = await rootOf(req.dir); const q = String(req.query || '');
  if (!q.trim()) throw new Error('Recherche vide.');
  const r = await git(root, ['grep', '-n', '-I', '--untracked', '--no-color', '--full-name', req.regex ? '-E' : '-F', ...(req.exact ? [] : ['-i']), '-e', q, '--', ...scope(req.path)], { timeout: NET_MS });
  if (r.code > 1 || r.code < 0) throw new Error(`Recherche impossible : ${why(r)}`);
  const hits = r.out.split('\n').filter((l) => l && !isSecret(l.slice(0, l.search(/:\d+:/))));
  return { hits: hits.slice(0, 150).map((l) => (l.length > 260 ? `${l.slice(0, 260)}…` : l)), total: hits.length };
}

async function history(req) {
  const root = await rootOf(req.dir); const at = scope(req.path);
  if (req.current) {
    const r = await git(root, ['diff', 'HEAD', '--no-color', '--no-ext-diff', '--no-textconv', '--', ...at, ...NO_SECRETS]);
    if (r.code !== 0) throw new Error(why(r));
    return { patch: clip(r.out, OUT_MAX) };
  }
  if (req.commit) {
    if (!/^[0-9a-f]{4,40}$/i.test(req.commit)) throw new Error('Donne le numéro du commit (hexadécimal).');
    const r = await git(root, ['show', '--no-color', '--no-ext-diff', '--no-textconv', '--stat', '--patch', '--date=short', '--format=%h %ad %an%n%B', req.commit, '--', ...at, ...NO_SECRETS]);
    if (r.code !== 0) throw new Error(`Commit illisible : ${why(r)}`);
    return { patch: clip(r.out, OUT_MAX) };
  }
  const r = await git(root, ['log', '-25', `--format=%h${SEP}%ad${SEP}%an${SEP}%s`, '--date=short', ...(req.text ? [`-S${req.text}`] : []), '--', ...at], { timeout: NET_MS });
  if (r.code !== 0) throw new Error(why(r));
  return { commits: r.out.trim().split('\n').filter(Boolean).map((l) => { const [id, date, author, subject] = l.split(SEP); return { id, date, author, subject }; }) };
}

/** Écrit un fichier validé. `sha` : empreinte du fichier montré à l'utilisateur ('' : il ne doit pas exister). */
async function apply(req) {
  const root = await rootOf(req.dir); const { full, rel } = await fileIn(root, req.path);
  if (typeof req.text !== 'string') throw new Error('Contenu manquant.');
  const there = existsSync(full) ? sha(readFileSync(full)) : '';
  if (there !== String(req.sha || '')) throw new Error(`${rel} a changé depuis la proposition : rien n'a été écrit. Relis-le et propose de nouveau.`);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, req.text);
  return { path: rel, sha: sha(Buffer.from(req.text, 'utf8')) };
}

// ---------- Vérifier le poste (Gradle, JDK, SDK Android) ----------

const uncomment = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'])\/\/.*$/gm, '$1');
const all = (text, re) => [...text.matchAll(re)].map((m) => m[1]);
const major = (v) => { const m = /^(?:1\.)?(\d+)/.exec(String(v || '')); return m ? Number(m[1]) : 0; };
const uniq = (list) => [...new Set(list)].sort((a, b) => String(a).localeCompare(String(b), 'en', { numeric: true }));

/** Ce que demandent les fichiers de build : { fichier: texte } → versions, chacune éventuellement en plusieurs exemplaires (modules). */
export function wantedTools(sources) {
  const w = { gradle: [], agp: [], compileSdk: [], buildTools: [], ndk: [], jdk: [] };
  for (const [file, raw] of Object.entries(sources)) {
    const name = file.split('/').pop();
    const t = /\.(properties|toml)$|^\./.test(name) ? raw.replace(/^\s*#.*$/gm, '') : uncomment(raw);
    if (name === 'gradle-wrapper.properties') { w.gradle.push(...all(t, /gradle-([\d.]+(?:-(?:rc|milestone)-\d+)?)-(?:bin|all)\.zip/g)); continue; }
    if (name === 'gradle-daemon-jvm.properties') { w.jdk.push(...all(t, /toolchainVersion\s*=\s*(\d+)/g)); continue; }
    if (name === '.java-version') { if (major(t.trim())) w.jdk.push(String(major(t.trim()))); continue; }
    w.compileSdk.push(...all(t, /compile[-_]?sdk(?:[-_]?version)?["']?\s*(?:=|\()?\s*["']?(\d{2}(?:\.\d+)?)\b/gi), ...all(t, /compileSdk\s*\{[^}]*?release\(\s*(\d{2})/g));
    w.buildTools.push(...all(t, /build[-_]?tools(?:[-_]?version)?["']?\s*(?:=|\()?\s*["'](\d+\.\d+\.\d+)/gi));
    w.ndk.push(...all(t, /ndk[-_]?version["']?\s*(?:=|\()?\s*["'](\d+\.\d+\.\d+)/gi));
    w.agp.push(...all(t, /com\.android\.tools\.build:gradle:(\d[\w.-]*)/g), ...all(t, /id\s*\(?\s*["']com\.android\.(?:application|library)["']\s*\)?\s*version\s*\(?\s*["'](\d[\w.-]*)/g),
      ...all(t, /^\s*(?:agp|android[-_]?gradle[-_]?plugin|android[-_]?plugin)\s*=\s*"(\d[\w.-]*)"/gim));
    w.jdk.push(...all(t, /jvmToolchain\s*\(?\s*(\d+)/g), ...all(t, /JavaLanguageVersion\.of\(\s*(\d+)/g));
  }
  return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, uniq(v)]));
}

/**
 * Compare le projet et le poste. ok : true (là), false (manque et bloque), null (à savoir, sans bloquer).
 * @returns {{ name: string, wanted: string, found: string, ok: ?boolean, fix?: string }[]}
 */
export function compareTools(want, have) {
  const rows = []; const add = (name, wanted, found, ok, fix = '') => rows.push({ name, wanted, found, ok, ...(fix ? { fix } : {}) });
  const jdkText = (j) => `${j.version} (${j.home})`;
  const daemon = have.jdks.find((j) => j.home === have.javaHome) || null;
  const min = want.agp.some((v) => major(v) >= 8) ? 17 : 0;
  if (want.gradle.length) for (const v of want.gradle) add('Gradle', v, have.gradle.includes(v) ? 'déjà téléchargé' : 'pas encore téléchargé', have.gradle.includes(v) ? true : null, have.gradle.includes(v) ? '' : './gradlew le télécharge au premier lancement');
  if (want.gradle.length) {
    const enough = have.jdks.filter((j) => major(j.version) >= (min || 1));
    if (!have.jdks.length) add('JDK', min ? `${min} ou plus` : 'un JDK', 'aucun', false, 'installer un JDK, ou Android Studio qui en contient un');
    else if (have.javaHome && !daemon) add('JAVA_HOME', min ? `${min} ou plus` : 'un JDK', `${have.javaHome} : aucun JDK à cet endroit`, false, `pointer JAVA_HOME vers ${enough.length ? jdkText(enough[0]) : 'un JDK'}`);
    else if (daemon && min && major(daemon.version) < min) add('JAVA_HOME', `${min} ou plus (plugin Android ${want.agp.at(-1)})`, jdkText(daemon), false, enough.length ? `pointer JAVA_HOME vers ${enough[0].home}` : `installer un JDK ${min}`);
    else if (daemon) add('JAVA_HOME', min ? `${min} ou plus` : 'un JDK', jdkText(daemon), true);
    else add('JAVA_HOME', min ? `${min} ou plus` : 'un JDK', `non défini ; disponible : ${have.jdks.map(jdkText).join(', ')}`, enough.length ? null : false, enough.length ? `en ligne de commande, le définir à ${enough[0].home}` : `installer un JDK ${min}`);
  }
  for (const v of want.jdk) { const hit = have.jdks.find((j) => major(j.version) === Number(v)); add('JDK du projet (toolchain)', v, hit ? jdkText(hit) : 'absent', hit ? true : null, hit ? '' : 'Gradle peut le télécharger si le projet le prévoit, sinon l’installer'); }
  const android = want.agp.length || want.compileSdk.length;
  if (android && !have.sdk) add('SDK Android', 'installé', 'introuvable', false, 'installer le SDK, ou définir ANDROID_HOME (ou sdk.dir dans local.properties)');
  if (have.sdk && android) {
    add('SDK Android', 'installé', have.sdk, true);
    const install = (id) => (have.sdkmanager ? `sdkmanager "${id}"` : `SDK Manager d’Android Studio : ${id} (sdkmanager n’est pas installé)`);
    const each = (name, list, there, id) => { for (const v of list) { const ok = there.includes(v); add(name, v, ok ? 'installé' : `absent (installés : ${there.slice(-4).join(', ') || 'aucun'})`, ok, ok ? '' : install(id(v))); } };
    each('Plateforme Android (compileSdk)', want.compileSdk, have.platforms, (v) => `platforms;android-${v}`);
    each('Build-tools', want.buildTools, have.buildTools, (v) => `build-tools;${v}`);
    each('NDK', want.ndk, have.ndk, (v) => `ndk;${v}`);
    if (!have.adb) add('adb', 'installé', 'absent', null, install('platform-tools'));
    if (!want.compileSdk.length) add('Plateforme Android (compileSdk)', 'non trouvée dans les fichiers de build', `installées : ${have.platforms.join(', ') || 'aucune'}`, null);
  }
  return rows;
}

const names = (dir) => { try { return readdirSync(dir).filter((n) => !n.startsWith('.')); } catch { return []; } };
/** JDK d'un dossier (fichier « release »), ou null. */
function jdkAt(home) {
  try { const v = /JAVA_VERSION="([^"]+)"/.exec(readFileSync(join(home, 'release'), 'utf8'))?.[1]; return v && existsSync(join(home, 'bin')) ? { home, version: v } : null; } catch { return null; }
}
/** Ce qui est installé sur cet ordinateur, lu sur le disque : aucun programme n'est lancé. */
function installedTools(root, env, home = homedir()) {
  const mac = '/Contents/Home';
  const sub = (dir, tail = '') => names(dir).map((n) => join(dir, n, tail));
  const homes = [
    env.JAVA_HOME,
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home', '/Applications/Android Studio.app/Contents/jre/Contents/Home', join(home, 'Applications/Android Studio.app/Contents/jbr/Contents/Home'),
    '/opt/android-studio/jbr', join(home, 'android-studio/jbr'), env.ProgramFiles && join(env.ProgramFiles, 'Android', 'Android Studio', 'jbr'),
    ...sub('/Library/Java/JavaVirtualMachines', mac), ...sub(join(home, 'Library/Java/JavaVirtualMachines'), mac), ...sub(join(home, '.sdkman/candidates/java')),
    ...sub(join(home, '.gradle/jdks')), ...sub(join(home, '.gradle/jdks'), mac), ...sub('/usr/lib/jvm'), ...(env.ProgramFiles ? sub(join(env.ProgramFiles, 'Java')) : []),
  ].filter(Boolean);
  const jdks = []; const seen = new Set();
  for (const h of homes) { const j = jdkAt(h); if (!j) continue; const real = realpathSync(h); if (seen.has(real)) continue; seen.add(real); jdks.push(j); }
  let fromFile = '';
  // Seul le chemin du SDK est tiré de local.properties : le reste du fichier peut contenir des secrets et n'est pas rendu.
  try { fromFile = (/^\s*sdk\.dir\s*=\s*(.+?)\s*$/m.exec(readFileSync(join(root, 'local.properties'), 'utf8'))?.[1] || '').replace(/\\(.)/g, '$1'); } catch { /* absent */ }
  const sdk = [fromFile, env.ANDROID_HOME, env.ANDROID_SDK_ROOT, join(home, 'Library/Android/sdk'), join(home, 'Android/Sdk'), env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Android', 'Sdk')].find((d) => d && existsSync(d)) || '';
  const bin = (n) => existsSync(n) || existsSync(`${n}.bat`) || existsSync(`${n}.exe`);
  return {
    javaHome: env.JAVA_HOME || '', jdks, sdk,
    platforms: sdk ? uniq(names(join(sdk, 'platforms')).map((n) => n.replace(/^android-/, ''))) : [], buildTools: sdk ? uniq(names(join(sdk, 'build-tools'))) : [], ndk: sdk ? uniq(names(join(sdk, 'ndk'))) : [],
    sdkmanager: !!sdk && names(join(sdk, 'cmdline-tools')).some((v) => bin(join(sdk, 'cmdline-tools', v, 'bin', 'sdkmanager'))), adb: !!sdk && bin(join(sdk, 'platform-tools', 'adb')),
    gradle: names(join(env.GRADLE_USER_HOME || join(home, '.gradle'), 'wrapper', 'dists')).map((n) => n.replace(/^gradle-|-(bin|all)$/g, '')),
  };
}
const BUILD_FILE = /(^|\/)(build\.gradle(\.kts)?|settings\.gradle(\.kts)?|gradle\.properties|gradle-wrapper\.properties|gradle-daemon-jvm\.properties|\.java-version|[\w.-]+\.versions\.toml)$|(^|\/)(buildSrc|build-logic)\/.*\.(kt|kts|gradle|groovy)$/;
/** Ce que demande un dépôt et ce qu'a l'ordinateur ; `files` : fichiers de build lus. */
export async function inspect(root, env) {
  const list = (await git(root, ['ls-files', '-z'])).out.split('\0').filter((f) => BUILD_FILE.test(f) && !isSecret(f)).slice(0, 600);
  const sources = {};
  for (const f of list) { try { const real = realpathSync(join(root, f)); if (inside(root, real) && statSync(real).size < 200_000) sources[f] = readFileSync(real, 'utf8'); } catch { /* retiré du disque */ } }
  return { want: wantedTools(sources), have: installedTools(root, env), files: list.length };
}
/** JDK pour lancer Gradle : JAVA_HOME s'il convient, sinon le plus ancien de ceux qui conviennent. */
export function jdkFor(want, have) {
  const min = want.agp.some((v) => major(v) >= 8) ? 17 : 0;
  const fits = have.jdks.filter((j) => major(j.version) >= (min || 11)).sort((a, b) => major(a.version) - major(b.version));
  return have.jdks.find((j) => j.home === have.javaHome && major(j.version) >= min) || fits[0] || (min ? null : have.jdks[0]) || null;
}
async function check(req, env) {
  const { want, have, files } = await inspect(await rootOf(req.dir), env);
  return { rows: files ? compareTools(want, have) : [], files };
}

/** `shellEnv` : environnement d'un shell de connexion (agent ssh, JAVA_HOME, ANDROID_HOME…), que Chrome ne donne pas à l'hôte. */
export async function codeOp(req = {}, shellEnv = () => ({})) {
  const env = () => ({ ...process.env, ...shellEnv() });
  switch (req.op) {
    case 'find': return findRepos(req);
    case 'root': return { dir: await rootOf(req.dir) };
    case 'open': return open(req, env());
    case 'place': return place(req, req.fetch ? env() : process.env);
    case 'update': return update(req, env());
    case 'clone': return clone(req, env());
    case 'remote': return setRemote(req, env());
    case 'hostKey': return hostKey(req, env());
    case 'trustHost': return trustHost(req, env());
    case 'read': return read(req);
    case 'files': return files(req);
    case 'grep': return grep(req);
    case 'history': return history(req);
    case 'apply': return apply(req);
    case 'check': return check(req, env());
    default: throw new Error(`Opération inconnue : ${req.op}`);
  }
}
