// Développer avec Mia, conversation reprise sur un autre ordinateur : un état des lieux précède la première réponse. Rien n'est écrit sur le
// disque hormis les références distantes (git fetch), et ni nom de fichier modifié ni chemin ne partent au modèle : le dépôt n'est
// pas encore ouvert ici, code_open demande toujours l'accord.
//
// `conv.codeAt` (facultatif, synchronisé avec la conversation ; absent = rien à comparer) : où en était chaque dépôt au dernier échange,
// [{ key, name, url, branch, head, upstream, ahead, dirty, device, at, seen? }]. device : l'ordinateur ; seen : ceux qui ont déjà fait
// l'état des lieux de ce relevé. Pas de chemin. Identifiant de l'ordinateur : clé locale « codeDevice », tirée au hasard, jamais synchronisée.
import { exclusive } from './lock.js';
import { host, codeOn, openRepos, knownRepos, projects, addRepo } from './code.js';
import { repoKey } from './reponotes.js';

const KEY = 'codeDevice';
export const deviceId = () => exclusive(async () => {
  const { [KEY]: known } = await chrome.storage.local.get(KEY);
  if (known) return known;
  const id = crypto.randomUUID(); await chrome.storage.local.set({ [KEY]: id }); return id;
});
const nb = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

/** Relevés qu'il reste à comparer sur cet ordinateur. */
export const pendingPlaces = (conv, device) => (Array.isArray(conv.codeAt) ? conv.codeAt : []).filter((r) => r.device !== device && !r.seen?.includes(device));

/** Après une réponse : où en sont les dépôts dont elle disposait. Un hôte trop ancien ou absent : rien n'est noté. */
export async function notePlaces(conv, repos, { ask = host, device } = {}) {
  if (!repos.length) return;
  const me = device || await deviceId();
  const states = await Promise.all(repos.map((r) => ask({ op: 'place', dir: r.dir }).then((s) => ({
    key: repoKey(s), name: r.name, url: s.url, branch: s.branch, head: s.full, upstream: !!s.upstream, ahead: s.ahead || 0, dirty: s.dirtyCount, device: me, at: Date.now(),
  }), () => null)));
  // Adresse changée hors de Mia depuis l'ouverture : celle de git fait foi (le dépôt de Mia, sans adresse notée, n'est pas concerné).
  for (const [i, r] of repos.entries()) if (!conv.temp && states[i]?.url && r.url !== undefined && states[i].url !== r.url) await addRepo(conv.id, { ...r, url: states[i].url });
  const fresh = states.filter(Boolean); if (!fresh.length) return;
  conv.codeAt = [...(Array.isArray(conv.codeAt) ? conv.codeAt : []).filter((r) => !fresh.some((f) => f.key === r.key)), ...fresh];
}

/** Ce qui diffère entre le relevé de l'autre ordinateur et le dépôt d'ici, en quelques mots chacun. */
export function placeGaps(was, now) {
  const gaps = [];
  if (was.dirty) gaps.push(`${nb(was.dirty, 'fichier modifié', 'fichiers modifiés')} mais pas committé${was.dirty > 1 ? 's' : ''} sur l’autre ordinateur`);
  const seen = now.seen || {};
  const offline = now.remote && !now.remote.ok;
  if (was.head && !seen.commit) gaps.push(`dernier commit (${was.head.slice(0, 7)}) introuvable ici, ${offline ? 'dépôt distant injoignable' : 'sans doute pas envoyé'}`);
  if (was.branch && was.branch !== now.branch) {
    gaps.push(`branche ${was.branch} ${seen.local ? 'pas ouverte ici' : seen.distant ? 'à récupérer ici' : 'absente ici'} (ouverte : ${now.branch || 'aucune'})`);
  } else if (seen.commit && !seen.inHead) gaps.push(now.behind ? `${nb(now.behind, 'commit')} de retard` : 'dernier commit absent de la branche ouverte');
  if (offline && seen.commit) gaps.push('dépôt distant injoignable');
  if (now.dirtyCount) gaps.push(`${nb(now.dirtyCount, 'fichier modifié', 'fichiers modifiés')} ici`);
  return gaps;
}

/** Le même dépôt sur cet ordinateur : par son adresse d'abord, le nom du dossier ne suffit pas quand elle est connue. */
async function findHere(was, { ask, settings, conv, self }) {
  const names = [was.name.split('/').pop(), was.key.split(/[/:]/).pop()].map((n) => n.toLowerCase());
  const known = [...await openRepos(conv.id), ...await knownRepos()].filter((r) => repoKey(r) === was.key).map((r) => r.dir);
  const root = projects(settings);
  const listed = root ? (await Promise.all([...new Set(names)].map((query) => ask({ op: 'find', root, query }).then((r) => r.repos, () => [])))).flat() : [];
  const dirs = [...new Set([...known, ...(self ? [self] : []), ...listed.filter((r) => names.includes(r.name.toLowerCase())).map((r) => r.dir)])].slice(0, 6);
  for (const dir of dirs) {
    const now = await ask({ op: 'place', dir, head: was.head, branch: was.branch, fetch: true }).catch((e) => { if (/trop anciens|pas installés/.test(e.message)) throw e; return null; });
    if (now && repoKey(now) === was.key) return now;
  }
  return null;
}

/**
 * État des lieux à faire avant de répondre, ou null. { rows: [{ name, gaps, missing }], note (pour l'utilisateur, '' si tout concorde),
 * text (pour le modèle), done() (à appeler une fois transmis) }.
 */
export async function placeReport(conv, settings, { ask = host, self = '', device, progress } = {}) {
  if (conv.temp || !conv.codeAt?.length) return null;
  const me = device || await deviceId();
  const pending = pendingPlaces(conv, me); if (!pending.length) return null;
  const done = () => { conv.codeAt = conv.codeAt.map((r) => (pending.includes(r) ? { ...r, seen: [...(r.seen || []), me].slice(-10) } : r)); };
  let rows = []; let blocked = '';
  if (!codeOn(settings)) blocked = '« Développer avec Mia » n’est pas activé sur cet ordinateur (Réglages → Fonctions)';
  else {
    try {
      for (const was of pending) {
        progress?.(was.name);
        const now = await findHere(was, { ask, settings, conv, self });
        if (!now) { rows.push({ name: was.name, url: was.url, gaps: [projects(settings) ? 'dépôt introuvable sur cet ordinateur' : 'dépôt introuvable ici, dossier des projets non réglé', ...placeGaps(was, { branch: was.branch, seen: { commit: true, inHead: true } }),
          ...(was.ahead ? [`${nb(was.ahead, 'commit')} pas envoyé${was.ahead > 1 ? 's' : ''} au dernier échange`] : [])] }); continue; }
        const { rows: tools = [] } = await ask({ op: 'check', dir: now.dir }).catch(() => ({}));
        rows.push({ name: was.name, branch: now.branch, gaps: placeGaps(was, now), missing: tools.filter((t) => t.ok === false).map((t) => t.name) });
      }
    } catch (e) { rows = []; blocked = e.message.replace(/\.$/, ''); }
  }
  const lines = rows.map((r) => ({ ...r, all: [...r.gaps, ...(r.missing?.length ? [`manque sur ce poste : ${r.missing.join(', ')}`] : [])] }));
  const off = lines.filter((r) => r.all.length);
  const note = blocked ? `Autre ordinateur, état des lieux impossible : ${blocked}.` : off.length ? `Autre ordinateur. ${off.map((r) => `${r.name} : ${r.all.join(' ; ')}`).join('. ')}.` : '';
  const last = new Date(Math.max(...pending.map((r) => r.at || 0))).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  const text = [
    `[État des lieux relevé par Mia avant ce message. La conversation reprend sur un AUTRE ordinateur que celui du dernier échange de code (${last}).`,
    'Ce qui précède sur les fichiers, compilations, applications lancées, appareils et journaux valait là-bas. Un changement « appliqué » plus haut n’est ici que s’il a été committé, envoyé, puis récupéré.',
    ...(blocked ? [`Rien n’a pu être comparé : ${blocked}.`] : lines.map((r) => `- ${r.name}${r.branch ? `, branche ouverte ici : ${r.branch}` : ''} : ${r.all.length ? r.all.join(' ; ') : 'même branche et même dernier commit, rien ne manque'}${r.url ? ` ; adresse : ${r.url}` : ''}`)),
    `${blocked ? '' : 'Si la demande touche au code, commence par ce qui diffère, en une phrase ou deux, avec la suite que tu conseilles (récupérer, changer de branche, retourner envoyer ce qui est resté là-bas), et ouvre le dépôt avec code_open. Ne refais pas de toi-même un travail resté sur l’autre ordinateur. '}Sinon, n’en parle pas.]`,
  ].join('\n');
  return { rows, note, text, done };
}

/** Texte ajouté à ce que le modèle reçoit d'un message (texte ou parties avec images). */
export function withPlace(message, text) {
  const body = message.api ?? message.text ?? '';
  message.api = Array.isArray(body) ? [...body, { type: 'text', text }] : `${body}\n\n${text}`;
}
