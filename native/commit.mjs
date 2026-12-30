// Développer avec Mia (lib/codegit.js), troisième partie : branche, commit et envoi. Chaque écriture est préparée (`…Plan` : ce que la carte
// montre) puis faite seulement si rien n'a bougé depuis. Seuls les fichiers montrés entrent dans le commit ; ce que l'utilisateur avait déjà
// mis de côté pour un autre commit y reste. Jamais de --force, d'amend ni de crochet sauté ; l'auteur est celui que git connaît.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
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

async function commitPlan(req) {
  const root = await rootOf(req.dir); const at = await current(root);
  const wanted = [...new Set((Array.isArray(req.files) ? req.files : []).map(String))];
  if (!wanted.length) throw new Error('donne les fichiers du commit.');
  if (wanted.length > FILES_MAX) throw new Error(`plus de ${FILES_MAX} fichiers : fais plusieurs commits plus petits.`);
  const author = [await line(root, ['config', 'user.name']), await line(root, ['config', 'user.email'])];
  if (!author[0] || !author[1]) throw new Error("git ne connaît pas l'auteur (user.name, user.email) dans ce dépôt : l'utilisateur doit le régler avant de committer.");
  const files = []; const print = createHash('sha256').update(`${at.branch}\n${at.head}\n`); const leaks = [];
  for (const path of wanted) {
    const { full, rel } = await fileIn(root, path); const there = existsSync(full);
    if (there && statSync(full).isDirectory()) throw new Error(`${rel} est un dossier : donne ses fichiers.`);
    const known = at.head ? (await git(root, ['cat-file', '-e', `HEAD:${rel}`])).code === 0 : false;
    if (!there && !known) throw new Error(`${rel} n'existe pas.`);
    const r = known ? await git(root, ['diff', 'HEAD', '--no-color', '--no-ext-diff', '--no-textconv', '--', `:(literal)${rel}`])
      : await git(root, ['diff', '--no-index', '--no-color', '--no-ext-diff', '--no-textconv', '--', '/dev/null', full]);
    if (r.code !== 0 && (known || r.code !== 1)) throw new Error(`Différence illisible : ${why(r)}`);
    if (known && !r.out) throw new Error(`${rel} n'a pas changé depuis le dernier commit.`);
    if (r.out.split('\n').some((l) => l.startsWith('+') && LEAK.test(l))) leaks.push(rel);
    const start = r.out.indexOf('\n@@ '); const patch = start < 0 ? '…fichier binaire, vide, ou droits changés' : r.out.slice(start + 1).trimEnd();
    files.push({ path: rel, state: known ? (there ? 'M' : 'D') : 'A', patch: patch.length > PATCH_MAX ? `${patch.slice(0, patch.lastIndexOf('\n', PATCH_MAX))}\n… différence trop longue pour être affichée en entier` : patch });
    print.update(`${rel}\0${there ? `${statSync(full).mode & 0o111 ? 'x' : '-'}${createHash('sha256').update(readFileSync(full)).digest('hex')}` : 'absent'}\n`);
  }
  // Un message vers l'extension fait 1 Mo au plus.
  let size = 0; for (const f of files) { size += f.patch.length; if (size > 300_000) f.patch = '…différence non affichée : commit trop gros'; }
  return { dir: root, ...at, author: author.join(' · '), files, leaks, print: print.digest('hex') };
}
async function commit(req, env, progress) {
  const p = await commitPlan(req);
  if (p.print !== req.print) throw new Error("les fichiers, la branche ou le dernier commit ont changé depuis la carte : rien n'a été enregistré. Propose de nouveau le commit.");
  const message = String(req.message || '').trim(); if (!message) throw new Error('message de commit vide.');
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

async function pushPlan(req, env) {
  const root = await rootOf(req.dir); const at = await current(root);
  if (!at.head) throw new Error('Aucun commit à envoyer.');
  const url = await line(root, ['remote', 'get-url', '--push', 'origin']); if (!url) throw new Error("Ce dépôt n'a pas d'adresse distante (origin).");
  const f = await git(root, ['fetch', '-q', 'origin'], { env, timeout: 60_000 }); if (f.code !== 0) throw new Error(`Dépôt distant injoignable, rien n'est envoyé : ${why(f)}`);
  // Toujours la branche distante du même nom : une branche partie de la principale la suit parfois encore.
  const there = await line(root, ['rev-parse', '-q', '--verify', `refs/remotes/origin/${at.branch}`]);
  if (there === at.head) throw new Error(`« ${at.branch} » est déjà à jour sur le dépôt distant : rien à envoyer.`);
  if (there && (await git(root, ['merge-base', '--is-ancestor', there, 'HEAD'])).code !== 0) throw new Error(`« ${at.branch} » a des commits distants que cet ordinateur n'a pas : à récupérer d'abord. Mia ne force jamais un envoi.`);
  const base = there || (await has(root, `refs/remotes/origin/${await mainOf(root)}`) ? `refs/remotes/origin/${await mainOf(root)}` : '');
  const log = (await line(root, ['log', '-51', '--format=%h %an : %s', base ? `${base}..HEAD` : 'HEAD'])).split('\n').filter(Boolean);
  return { dir: root, ...at, url: cleanUrl(url), print: createHash('sha256').update(url).digest('hex'), there, isNew: !there, commits: log.slice(0, 50), more: log.length > 50 };
}
async function push(req, env, progress) {
  const p = await pushPlan(req, env);
  if (p.head !== req.head || p.branch !== req.branch || p.print !== req.print || p.there !== req.there) throw new Error("la branche, ses commits ou l'adresse ont changé depuis la carte : rien n'a été envoyé. Demande de nouveau l'envoi.");
  progress('envoi, et vérifications du dépôt s’il en a');
  // Le commit montré, vers la branche montrée ; un refus du serveur (branche protégée, droits) est rendu tel quel.
  const r = await gitRun(p.dir, ['push', 'origin', `${p.head}:refs/heads/${p.branch}`], env);
  if (r.stopped) return { stopped: true };
  if (r.code !== 0) throw new Error(`Envoi refusé : ${why({ err: r.out })}`);
  await gitRun(p.dir, ['branch', '-q', `--set-upstream-to=origin/${p.branch}`, p.branch], env);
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
  return { dir: root, ...at, target, url: cleanUrl(await line(root, ['remote', 'get-url', 'origin'])), hint: tree.some((p) => p === '.gitlab-ci.yml' || p.startsWith('.gitlab/')) ? 'gitlab' : '',
    pushed: await line(root, ['rev-parse', '-q', '--verify', `refs/remotes/origin/${at.branch}`]) === at.head, commits: commits.slice(0, 50), more: commits.length > 50, stat: (await git(root, ['diff', '--stat=120', '--no-color', '--no-ext-diff', `${base}...HEAD`])).out.trimEnd().slice(-6000), templates };
}

/** null : pas une opération d'ici. */
export function commitOp(req, shellEnv, progress) {
  const env = () => ({ ...process.env, ...shellEnv() });
  switch (req.op) {
    case 'branchPlan': return branchPlan(req);
    case 'branch': return branch(req, env());
    case 'commitPlan': return commitPlan(req);
    case 'commit': return commit(req, env(), progress);
    case 'mrPlan': return mrPlan(req, env());
    case 'pushPlan': return pushPlan(req, env());
    case 'push': return push(req, env(), progress);
    default: return null;
  }
}
