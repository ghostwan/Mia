// Développer avec Mia (lib/codegit.js), troisième partie : branche, commit et envoi. Chaque écriture est préparée (`…Plan` : ce que la carte
// montre) puis faite seulement si rien n'a bougé depuis. Seuls les fichiers montrés entrent dans le commit ; ce que l'utilisateur avait déjà
// mis de côté pour un autre commit y reste. Jamais de --force, d'amend ni de crochet sauté ; l'auteur est celui que git connaît.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { rootOf, fileIn, git, line, why, cleanUrl, mainOf } from './code.mjs';
import { run } from './gradle.mjs';

const BRANCH = /^(?!-)(?!.*(\.\.|\/\/|@\{|\.lock(\/|$)))[A-Za-z0-9][\w./#+-]{0,150}(?<![./])$/;
const HOOKS_MS = 15 * 60_000; // un crochet de commit ou d'envoi peut lancer des tests
const PATCH_MAX = 20_000;
const FILES_MAX = 60;
const LITERAL = { GIT_LITERAL_PATHSPECS: '1', GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', GIT_PAGER: 'cat', LC_ALL: 'C' };
const gitRun = (root, args, env, more = {}) => run('git', ['-C', root, ...args], { cwd: root, env: { ...env, ...LITERAL }, timeout: HOOKS_MS, ...more });
const has = async (root, ref) => (await git(root, ['rev-parse', '-q', '--verify', ref])).code === 0;

/** Secret reconnaissable dans une ligne ajoutée. */
const LEAK = /-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:gh[pousr]_\w{30,}|github_pat_\w{30,}|glpat-[\w-]{15,}|AKIA[0-9A-Z]{16}|xox[abprs]-[\w-]{10,}|AIza[\w-]{30,}|sk-[\w-]{30,})/;

/** Auteur qui est un modèle ou son outil, jamais une personne : « Claude Martin » passe, « Claude » non. */
export const isModel = (author) => /^\s*(claude|claude code|(github )?copilot( cli)?|codex|chatgpt|gpt[\w.-]*|gemini|cursor( agent)?|devin)\s*(\[bot\])?\s*(<|·|$)/i.test(author) || /noreply@anthropic\.com|(^|[<+\s])copilot@|@openai\.com|cursoragent@/i.test(author);
const AUTHOR = /^([^<>\n\0]{1,80}?) <([^<>\s@]{1,80}@[^<>\s@]{1,120})>$/;
// git veut une adresse. Pour un nom donné seul (« Mia ») : celle-ci, choisie par l'utilisateur.
const NO_MAIL = 'mia@dev.com';
const fullAuthor = (a) => { const s = String(a || '').trim(); return s && !/[<>@]/.test(s) ? `${s} <${NO_MAIL}>` : s; };
/** Auteurs à proposer pour le dépôt de Mia : celui réglé pour ce dépôt seulement, puis les personnes de l'historique. L'identité générale de l'ordinateur, souvent professionnelle, n'est pas proposée. */
async function knownAuthors(root) {
  const [name, mail] = [await line(root, ['config', '--local', 'user.name']), await line(root, ['config', '--local', 'user.email'])];
  const past = (await line(root, ['log', '-300', '--format=%an <%ae>'])).split('\n');
  return [...new Set(['Mia', name && mail ? `${name} <${mail}>` : '', ...past])].filter((a) => AUTHOR.test(fullAuthor(a)) && !a.includes(NO_MAIL) && !isModel(a)).slice(0, 5);
}

async function current(root) {
  const branch = await line(root, ['symbolic-ref', '--short', '-q', 'HEAD']);
  if (!branch) throw new Error("Aucune branche n'est ouverte (HEAD détachée) : crée ou ouvre d'abord une branche.");
  const gitDir = await line(root, ['rev-parse', '--absolute-git-dir']);
  const busy = [['MERGE_HEAD', 'une fusion'], ['rebase-merge', 'un rebase'], ['rebase-apply', 'un rebase'], ['CHERRY_PICK_HEAD', 'un cherry-pick'], ['REVERT_HEAD', 'un revert']].find(([f]) => existsSync(`${gitDir}/${f}`));
  if (busy) throw new Error(`${busy[1]} est en cours dans ce dépôt : l'utilisateur doit le finir ou l'abandonner d'abord.`);
  const main = await mainOf(root);
  return { branch, head: await line(root, ['rev-parse', '-q', '--verify', 'HEAD']), onMain: branch === main };
}

// ---------- Branche ----------

async function branchPlan(req) {
  const root = await rootOf(req.dir); const name = String(req.name || '').trim();
  if (!BRANCH.test(name) || name === 'HEAD') throw new Error(`Nom de branche invalide : ${name}`);
  const from = String(req.from || '').trim(); const now = await line(root, ['symbolic-ref', '--short', '-q', 'HEAD']);
  if (now === name) throw new Error(`« ${name} » est déjà la branche ouverte.`);
  const local = await has(root, `refs/heads/${name}`); const remote = !local && await has(root, `refs/remotes/origin/${name}`);
  if (from && (local || remote)) throw new Error(`La branche « ${name} » existe déjà : ouvre-la sans from, ou choisis un autre nom.`);
  if (from && (!BRANCH.test(from) || !await has(root, `${from}^{commit}`))) throw new Error(`Point de départ inconnu : ${from}`);
  return { dir: root, name, from, now, kind: local ? 'local' : remote ? 'remote' : 'new' };
}
async function branch(req, env) {
  const p = await branchPlan(req);
  if (p.kind !== req.kind) throw new Error('la branche a changé depuis la demande : recommence.');
  // Les modifications en cours suivent ; si elles gênent, git refuse et ne touche à rien.
  const args = p.kind === 'new' ? ['switch', '-q', '--no-track', '-c', p.name, ...(p.from ? [p.from] : [])] : p.kind === 'remote' ? ['switch', '-q', '--track', '-c', p.name, `origin/${p.name}`] : ['switch', '-q', p.name];
  const r = await gitRun(p.dir, args, env);
  if (r.code !== 0) throw new Error(`Branche non ouverte, rien n'a changé : ${why(r)}`);
  return p;
}

// ---------- Commit ----------

/** Différence d'un fichier avec le dernier commit ; `known` : il y figure déjà. */
async function diffOf(root, rel, known) {
  const r = known ? await git(root, ['diff', 'HEAD', '--no-color', '--no-ext-diff', '--no-textconv', '--', `:(literal)${rel}`])
    : await git(root, ['diff', '--no-index', '--no-color', '--no-ext-diff', '--no-textconv', '--', '/dev/null', join(root, rel)]);
  if (r.code !== 0 && (known || r.code !== 1)) throw new Error(`Différence illisible : ${why(r)}`);
  const start = r.out.indexOf('\n@@ '); const patch = start < 0 ? '…fichier binaire, vide, ou droits changés' : r.out.slice(start + 1).trimEnd();
  return { out: r.out, patch: patch.length > PATCH_MAX ? `${patch.slice(0, patch.lastIndexOf('\n', PATCH_MAX))}\n… différence trop longue pour être affichée en entier` : patch };
}
/** Modifications en cours, celles de l'utilisateur comme celles de Mia : fichiers et différences avec le dernier commit. */
async function changes(req) {
  const root = await rootOf(req.dir); const head = await has(root, 'HEAD');
  const st = await git(root, ['status', '--porcelain', '-z', '--no-renames', '-uall']); if (st.code !== 0) throw new Error(why(st));
  const all = st.out.split('\0').filter(Boolean).map((l) => ({ code: l.slice(0, 2), path: l.slice(3) })); const files = []; let size = 0;
  for (const { code, path } of all.slice(0, 200)) {
    const gone = !existsSync(join(root, path)); const known = head && (await git(root, ['cat-file', '-e', `HEAD:${path}`])).code === 0; if (gone && !known) continue; // ajouté puis retiré : rien à montrer
    const f = { path, state: /U|AA|DD/.test(code) ? 'U' : gone ? 'D' : known ? 'M' : 'A' }; files.push(f);
    try { if (!gone) await fileIn(root, path); f.patch = files.length > FILES_MAX || size > 300_000 ? '…différence non affichée : trop de modifications' : (await diffOf(root, path, known)).patch; } catch (e) { f.patch = `…${e.message.replace(/\s+/g, ' ')}`; }
    size += f.patch.length;
  }
  return { branch: await line(root, ['symbolic-ref', '--short', '-q', 'HEAD']), files, total: all.length };
}

async function commitPlan(req) {
  const root = await rootOf(req.dir); const at = await current(root);
  const wanted = [...new Set((Array.isArray(req.files) ? req.files : []).map(String))];
  if (!wanted.length) throw new Error('donne les fichiers du commit.');
  if (wanted.length > FILES_MAX) throw new Error(`plus de ${FILES_MAX} fichiers : fais plusieurs commits plus petits.`);
  const author = [await line(root, ['config', 'user.name']), await line(root, ['config', 'user.email'])];
  if (!req.self && (!author[0] || !author[1])) throw new Error("git ne connaît pas l'auteur (user.name, user.email) dans ce dépôt : l'utilisateur doit le régler avant de committer.");
  if (!req.self && isModel(`${author[0]} <${author[1]}>`)) throw new Error(`l'auteur réglé dans git est un modèle (${author.join(' · ')}) : l'utilisateur doit mettre son nom (user.name, user.email).`);
  const files = []; const print = createHash('sha256').update(`${at.branch}\n${at.head}\n`); const leaks = [];
  for (const path of wanted) {
    const { full, rel } = await fileIn(root, path); const there = existsSync(full);
    if (there && statSync(full).isDirectory()) throw new Error(`${rel} est un dossier : donne ses fichiers.`);
    const known = at.head ? (await git(root, ['cat-file', '-e', `HEAD:${rel}`])).code === 0 : false;
    if (!there && !known) throw new Error(`${rel} n'existe pas.`);
    const { out, patch } = await diffOf(root, rel, known);
    if (known && !out) throw new Error(`${rel} n'a pas changé depuis le dernier commit.`);
    if (out.split('\n').some((l) => l.startsWith('+') && LEAK.test(l))) leaks.push(rel);
    files.push({ path: rel, state: known ? (there ? 'M' : 'D') : 'A', patch });
    print.update(`${rel}\0${there ? `${statSync(full).mode & 0o111 ? 'x' : '-'}${createHash('sha256').update(readFileSync(full)).digest('hex')}` : 'absent'}\n`);
  }
  // Un message vers l'extension fait 1 Mo au plus.
  let size = 0; for (const f of files) { size += f.patch.length; if (size > 300_000) f.patch = '…différence non affichée : commit trop gros'; }
  return { dir: root, ...at, author: req.self ? '' : author.join(' · '), ...(req.self ? { authors: await knownAuthors(root) } : {}), files, leaks, print: print.digest('hex') };
}
async function commit(req, env, progress) {
  const p = await commitPlan(req);
  if (p.print !== req.print) throw new Error("les fichiers, la branche ou le dernier commit ont changé depuis la carte : rien n'a été enregistré. Propose de nouveau le commit.");
  const message = String(req.message || '').trim(); if (!message) throw new Error('message de commit vide.');
  if (/^\s*(co-authored-by|assisted-by|generated-by)\s*:.*(claude|copilot|anthropic|openai|gpt|gemini|cursor)/im.test(message)) throw new Error("le message nomme un modèle comme auteur : à retirer.");
  if (req.self) { // dépôt de Mia : le nom choisi dans la carte, pour l'auteur comme pour qui enregistre ; la configuration de git ne change pas
    const m = AUTHOR.exec(fullAuthor(req.author)); if (!m) throw new Error('auteur manquant : un nom, ou « Nom <adresse> ».'); if (isModel(req.author)) throw new Error('un commit ne porte jamais le nom d’un modèle.');
    env = { ...env, GIT_AUTHOR_NAME: m[1], GIT_AUTHOR_EMAIL: m[2], GIT_COMMITTER_NAME: m[1], GIT_COMMITTER_EMAIL: m[2] };
  }
  const paths = p.files.map((f) => f.path);
  // Un fichier inconnu de git doit être annoncé pour entrer dans un commit limité à une liste ; retiré si le commit échoue.
  const added = []; for (const f of p.files) if (f.state === 'A' && (await git(p.dir, ['ls-files', '--error-unmatch', '--', `:(literal)${f.path}`])).code !== 0) added.push(f.path);
  if (added.length) { const r = await gitRun(p.dir, ['add', '-N', '--', ...added], env); if (r.code !== 0) throw new Error(`Commit impossible : ${why(r)}`); }
  progress('enregistrement, et vérifications du dépôt s’il en a');
  const r = await gitRun(p.dir, ['commit', '-q', '--only', '-F', '-', '--', ...paths], env, { input: `${message}\n` });
  if (r.code !== 0) {
    if (added.length && await line(p.dir, ['rev-parse', '-q', '--verify', 'HEAD']) === p.head) await gitRun(p.dir, p.head ? ['reset', '-q', '--', ...added] : ['rm', '-q', '--cached', '--', ...added], env);
    if (r.stopped) return { stopped: true };
    throw new Error(`Commit refusé, rien n'a été enregistré : ${(r.out.trim() || 'raison inconnue').slice(-1500)}`);
  }
  const left = (await git(p.dir, ['status', '--porcelain', '-z'])).out.split('\0').filter(Boolean).length;
  return { id: await line(p.dir, ['rev-parse', '--short', 'HEAD']), branch: p.branch, subject: await line(p.dir, ['log', '-1', '--format=%s']), author: await line(p.dir, ['log', '-1', '--format=%an <%ae>']), files: paths.length, left };
}

// ---------- Envoi ----------

/**
 * Droit d'écrire sur un dépôt distant, avec le compte que git utilise ici : envoi à blanc d'une branche qui n'est jamais créée. true, false,
 * ou null si on ne peut pas le savoir (réseau). Une branche protégée ne se voit qu'à l'envoi.
 */
async function canPush(root, remote, env) {
  const r = await gitRun(root, ['-c', 'core.hooksPath=/dev/null', 'push', '--dry-run', '-q', remote, 'HEAD:refs/heads/mia/verification-des-droits'], env, { timeout: 60_000 });
  return r.code === 0 ? true : /\b40[134]\b|denied|permission|not allowed|not found|authentication|could not read username|read.only/i.test(r.out) ? false : null;
}
const FORK = /^(https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)[\w.-]+\/[\w.-]+?(\.git)?\/?$/;
/** Où envoyer : origin ; pour le dépôt de Mia sans droit dessus, le fork déjà connu de git, ou celui que donne l'utilisateur. */
async function pushTarget(root, req, env) {
  const origin = await line(root, ['remote', 'get-url', '--push', 'origin']); if (!origin) throw new Error("Ce dépôt n'a pas d'adresse distante (origin).");
  if (!req.self || await canPush(root, 'origin', env)) return { remote: 'origin', url: origin };
  for (const name of (await line(root, ['remote'])).split('\n').filter((n) => n && n !== 'origin')) if (await canPush(root, name, env)) return { remote: name, url: await line(root, ['remote', 'get-url', '--push', name]), fork: true };
  const url = String(req.fork || '').trim();
  if (!url) throw new Error("L'utilisateur n'a pas le droit d'envoyer sur le dépôt de Mia, et aucun fork n'est connu ici. Demande-lui l'adresse du sien (il le crée sur https://github.com/ghostwan/Mia/fork), puis redonne-la dans fork.");
  if (!FORK.test(url)) throw new Error('Adresse de fork invalide : une adresse GitHub est attendue.');
  if (!await canPush(root, url, env)) throw new Error(`Impossible d'écrire sur ${cleanUrl(url)} avec le compte git de cet ordinateur.`);
  return { remote: url, url, fork: true, add: true };
}

async function pushPlan(req, env) {
  const root = await rootOf(req.dir); const at = await current(root);
  if (!at.head) throw new Error('Aucun commit à envoyer.');
  const to = await pushTarget(root, req, env); if (to.fork && at.onMain) throw new Error(`Sur le fork, une branche par sujet : crée-la d'abord (code_branch), pas « ${at.branch} ».`);
  const f = await git(root, ['fetch', '-q', 'origin'], { env, timeout: 60_000 }); if (f.code !== 0) throw new Error(`Dépôt distant injoignable, rien n'est envoyé : ${why(f)}`);
  // Toujours la branche distante du même nom : une branche partie de la principale la suit parfois encore.
  const seen = await git(root, ['ls-remote', '--heads', '--', to.remote, `refs/heads/${at.branch}`], { env, timeout: 60_000 }); if (seen.code !== 0) throw new Error(`Dépôt distant injoignable, rien n'est envoyé : ${why(seen)}`);
  const there = /^[0-9a-f]{40,64}/.exec(seen.out)?.[0] || '';
  if (there === at.head) throw new Error(`« ${at.branch} » est déjà à jour sur le dépôt distant : rien à envoyer.`);
  if (there && (await git(root, ['merge-base', '--is-ancestor', there, 'HEAD'])).code !== 0) throw new Error(`« ${at.branch} » a des commits distants que cet ordinateur n'a pas : à récupérer d'abord. Mia ne force jamais un envoi.`);
  const main = `refs/remotes/origin/${await mainOf(root)}`; const base = there || (await has(root, main) ? main : '');
  const log = (await line(root, ['log', '-51', '--format=%h %an : %s', base ? `${base}..HEAD` : 'HEAD'])).split('\n').filter(Boolean);
  return { dir: root, ...at, url: cleanUrl(to.url), remote: to.remote, fork: !!to.fork, add: !!to.add, print: createHash('sha256').update(to.url).digest('hex'), there, isNew: !there, commits: log.slice(0, 50), more: log.length > 50 };
}
async function push(req, env, progress) {
  progress('vérification avant envoi'); const p = await pushPlan(req, env);
  if (p.head !== req.head || p.branch !== req.branch || p.print !== req.print || p.there !== req.there) throw new Error("la branche, ses commits ou l'adresse ont changé depuis la carte : rien n'a été envoyé. Demande de nouveau l'envoi.");
  progress('envoi, et vérifications du dépôt s’il en a');
  // Le commit montré, vers la branche montrée ; un refus du serveur (branche protégée, droits) est rendu tel quel.
  const r = await gitRun(p.dir, ['push', p.remote, `${p.head}:refs/heads/${p.branch}`], env);
  if (r.stopped) return { stopped: true };
  if (r.code !== 0) throw new Error(`Envoi refusé : ${why({ err: r.out })}`);
  let name = p.remote; if (p.add) { name = 'fork'; await gitRun(p.dir, ['remote', 'add', name, p.remote], env); await gitRun(p.dir, ['fetch', '-q', name], env); }
  await gitRun(p.dir, ['branch', '-q', `--set-upstream-to=${name}/${p.branch}`, p.branch], env);
  const link = [...r.out.matchAll(/https?:\/\/[^\s]+/g)].map((m) => m[0]).find((u) => /merge_requests|\/pull\/|pull-requests/.test(u)) || '';
  return { branch: p.branch, url: p.url, sent: p.commits.length, link };
}

// ---------- Merge request ----------

const NAMED = /^(?:\.gitlab\/merge_request_templates|(?:\.github\/|docs\/)?pull_request_template)\/([^/]+)\.md$/i;
const SINGLE = /^(?:\.github\/|docs\/|\.gitlab\/)?(?:pull_request_template|merge_request_template)\.md$/i;
/** Ce que contiendrait la merge request, et les modèles de description du dépôt, lus dans la branche cible comme le fait la forge. */
async function mrPlan(req, env) {
  const root = await rootOf(req.dir); const at = await current(root); const target = String(req.target || '').trim() || await mainOf(root);
  if (!target || !BRANCH.test(target)) throw new Error('Branche cible inconnue : précise target.');
  if (at.branch === target) throw new Error(`Tu es sur « ${target} », la branche cible : crée d'abord une branche (code_branch) avec les changements.`);
  const f = await git(root, ['fetch', '-q', 'origin'], { env, timeout: 60_000 }); if (f.code !== 0) throw new Error(`Dépôt distant injoignable : ${why(f)}`);
  const base = `refs/remotes/origin/${target}`; if (!await has(root, base)) throw new Error(`La branche « ${target} » n'existe pas sur le dépôt distant.`);
  const commits = (await line(root, ['log', '-51', '--format=%h %s', `${base}..HEAD`])).split('\n').filter(Boolean);
  if (!commits.length) throw new Error(`Aucun commit de plus que « ${target} » : rien à proposer.`);
  const tree = (await git(root, ['ls-tree', '-r', '-z', '--name-only', base])).out.split('\0').filter(Boolean); const templates = [];
  for (const path of tree) {
    const name = NAMED.exec(path)?.[1] || (SINGLE.test(path) ? 'Default' : ''); if (!name || templates.length >= 12) continue;
    const text = (await git(root, ['show', `${base}:${path}`])).out.trim(); if (text) templates.push({ name, text: text.slice(0, 12000) });
  }
  // Envoyée sur le dépôt lui-même, ou sur un fork (autre dépôt distant que la branche suit).
  const up = await line(root, ['config', `branch.${at.branch}.remote`]); const other = up && up !== 'origin' && !/[/:]/.test(up) ? up : '';
  if (other) await git(root, ['fetch', '-q', other], { env, timeout: 60_000 });
  const sent = { head: await line(root, ['rev-parse', '-q', '--verify', `refs/remotes/${other || 'origin'}/${at.branch}`]), fork: other ? cleanUrl(await line(root, ['remote', 'get-url', other])) : '' };
  return { dir: root, ...at, target, url: cleanUrl(await line(root, ['remote', 'get-url', 'origin'])), hint: tree.some((p) => p === '.gitlab-ci.yml' || p.startsWith('.gitlab/')) ? 'gitlab' : '',
    pushed: sent.head === at.head, head: at.head, fork: sent.fork, commits: commits.slice(0, 50), more: commits.length > 50, stat: (await git(root, ['diff', '--stat=120', '--no-color', '--no-ext-diff', `${base}...HEAD`])).out.trimEnd().slice(-6000), templates };
}

/** null : pas une opération d'ici. */
export function commitOp(req, shellEnv, progress) {
  const env = () => ({ ...process.env, ...shellEnv() });
  switch (req.op) {
    case 'branchPlan': return branchPlan(req);
    case 'branch': return branch(req, env());
    case 'changes': return changes(req);
    case 'commitPlan': return commitPlan(req);
    case 'commit': return commit(req, env(), progress);
    case 'mrPlan': return mrPlan(req, env());
    case 'canPush': return rootOf(req.dir).then(async (root) => ({ may: await canPush(root, 'origin', env()) }));
    case 'pushPlan': return pushPlan(req, env());
    case 'push': return push(req, env(), progress);
    default: return null;
  }
}
