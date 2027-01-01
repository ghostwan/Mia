// GitLab : chercher dans le code, lire un fichier, suivre les merge requests. Seule écriture : lancer un pipeline, validé dans le chat.
// Comme pour Jira et Confluence, Mia réutilise la session du navigateur ; un jeton personnel
// sert de repli quand l'instance refuse la session sur son API. Le jeton proposé a le droit `api` (lecture et
// pipelines : GitLab n'a pas de droit plus étroit pour en déclencher) ; `read_api` suffit aux lectures.

const clip = (s, n) => { const t = String(s || ''); return t.length > n ? `${t.slice(0, n)}…` : t; };
export const gitlabRoot = (settings) => (settings.services.gitlab.baseUrl || '').trim().replace(/\/+$/, '');
export const gitlabProjects = (settings) => settings.services.gitlab.projects.split(/[\n,;]/).map((p) => p.trim().replace(/^\/+|\/+$/g, '')).filter(Boolean);
const id = (project) => encodeURIComponent(String(project || '').trim().replace(/^\/+|\/+$/g, ''));

async function gitlab(settings, path, { raw = false, body } = {}) {
  const root = gitlabRoot(settings);
  const { token } = settings.services.gitlab;
  let res;
  try {
    res = await fetch(`${root}/api/v4${path}`, { credentials: 'include', ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}), headers: { Accept: raw ? 'text/plain' : 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { 'PRIVATE-TOKEN': token } : {}) } });
  } catch (e) {
    throw new Error(`GitLab injoignable (${e.message}). Vérifiez l'URL dans les réglages et votre VPN.`);
  }
  if (res.status === 401 || (res.redirected && /sign_in|login/i.test(res.url))) {
    throw new Error(token ? 'GitLab refuse le jeton : vérifiez-le dans les réglages (droit api, ou read_api pour la lecture seule).' : "Non connecté à GitLab : ouvrez GitLab dans un onglet et connectez-vous. Si cela ne suffit pas, votre instance refuse la session du navigateur : ajoutez un jeton personnel (droit api, ou read_api pour la lecture seule) dans les réglages.");
  }
  if (!res.ok) {
    const detail = await res.json().then((j) => j.message || j.error || '').then((m) => (typeof m === 'string' ? m : JSON.stringify(m))).catch(() => '');
    const err = new Error(`GitLab a répondu ${res.status}${res.status === 404 ? ' (projet, fichier ou branche introuvable, ou accès refusé)' : ''}${detail ? ` : ${clip(detail, 300)}` : ''}`);
    err.status = res.status;
    throw err;
  }
  return raw ? res.text() : res.json();
}

export async function gitlabUser(settings) {
  const me = await gitlab(settings, '/user');
  return me.name || me.username || 'connecté';
}

export async function listProjects(settings, { query = '' }) {
  const list = await gitlab(settings, `/projects?membership=true&simple=true&order_by=last_activity_at&per_page=25${query ? `&search=${encodeURIComponent(query)}` : ''}`);
  return list.map((p) => `${p.path_with_namespace} | ${clip(p.description, 100) || '—'} | branche par défaut : ${p.default_branch || '—'} | ${p.web_url}`).join('\n') || 'Aucun projet trouvé.';
}

/** Cherche un texte dans le code d'un projet, ou des projets configurés quand aucun n'est précisé. */
export async function searchCode(settings, { project = '', query, ref = '' }) {
  const root = gitlabRoot(settings);
  const projects = project ? [project] : gitlabProjects(settings);
  if (!projects.length) throw new Error("Aucun projet indiqué : précise le paramètre project (voir gitlab_projects), ou renseignez les projets principaux dans les réglages de Mia.");
  const results = await Promise.all(projects.slice(0, 8).map(async (p) => {
    try {
      const hits = await gitlab(settings, `/projects/${id(p)}/search?scope=blobs&per_page=12&search=${encodeURIComponent(query)}${ref ? `&ref=${encodeURIComponent(ref)}` : ''}`);
      return hits.map((h) => `${p} | ${h.path}:${h.startline} | ${root}/${p}/-/blob/${h.ref || ref || 'HEAD'}/${h.path}#L${h.startline}\n${clip(String(h.data || '').trim(), 500).replace(/^/gm, '    ')}`);
    } catch (e) {
      return [`${p} : ${e.message}`];
    }
  }));
  return results.flat().join('\n') || 'Aucune occurrence. Essaie un autre mot (nom de classe, de fonction, de clé) : la recherche porte sur le texte exact.';
}

/** Lit un fichier avec ses numéros de ligne ; `start` et `lines` découpent les longs fichiers. */
export async function readFile(settings, { project, path, ref = 'HEAD', start = 1, lines = 400 }) {
  const text = await gitlab(settings, `/projects/${id(project)}/repository/files/${encodeURIComponent(path.replace(/^\/+/, ''))}/raw?ref=${encodeURIComponent(ref)}`, { raw: true });
  const all = text.split('\n');
  const from = Math.max(1, Math.round(start));
  const count = Math.min(600, Math.max(1, Math.round(lines)));
  const part = all.slice(from - 1, from - 1 + count);
  return `${project}/${path} (${ref}), lignes ${from} à ${from + part.length - 1} sur ${all.length} — ${gitlabRoot(settings)}/${project}/-/blob/${ref}/${path}#L${from}\n${part.map((l, i) => `${from + i}\t${l}`).join('\n')}${from - 1 + count < all.length ? `\n[… suite à partir de la ligne ${from + count} : rappelle l'outil avec start]` : ''}`;
}

export async function listTree(settings, { project, path = '', ref = '' }) {
  const list = await gitlab(settings, `/projects/${id(project)}/repository/tree?per_page=100&path=${encodeURIComponent(path)}${ref ? `&ref=${encodeURIComponent(ref)}` : ''}`);
  return list.map((e) => `${e.type === 'tree' ? '📁' : '📄'} ${e.path}`).join('\n') || 'Dossier vide ou introuvable.';
}

export async function listMergeRequests(settings, { project = '', state = 'opened', query = '' }) {
  const projects = project ? [project] : gitlabProjects(settings);
  if (!projects.length) throw new Error('Aucun projet indiqué : précise le paramètre project, ou renseignez les projets principaux dans les réglages de Mia.');
  const results = await Promise.all(projects.slice(0, 8).map(async (p) => {
    try {
      const list = await gitlab(settings, `/projects/${id(p)}/merge_requests?state=${encodeURIComponent(state)}&order_by=updated_at&per_page=15${query ? `&search=${encodeURIComponent(query)}` : ''}`);
      return list.map((m) => `${p} !${m.iid} | ${clip(m.title, 110)} | ${m.state}${m.draft ? ' (brouillon)' : ''} | ${m.author?.name || '—'} → relecteurs : ${(m.reviewers || []).map((r) => r.name).join(', ') || '—'} | ${m.source_branch} → ${m.target_branch} | maj ${(m.updated_at || '').slice(0, 10)} | ${m.web_url}`);
    } catch (e) {
      return [`${p} : ${e.message}`];
    }
  }));
  return results.flat().join('\n') || 'Aucune merge request.';
}

/** Une merge request : description, discussion et modifications (diffs abrégés). */
export async function readMergeRequest(settings, { project, iid }) {
  const base = `/projects/${id(project)}/merge_requests/${encodeURIComponent(iid)}`;
  const [mr, changes, notes] = await Promise.all([
    gitlab(settings, base),
    gitlab(settings, `${base}/changes`).catch(() => ({ changes: [] })),
    gitlab(settings, `${base}/notes?sort=asc&per_page=40`).catch(() => []),
  ]);
  const files = (changes.changes || []).slice(0, 30).map((c) => `--- ${c.new_path}${c.new_file ? ' (nouveau)' : c.deleted_file ? ' (supprimé)' : ''}\n${clip(c.diff, 1500)}`);
  const talk = notes.filter((n) => !n.system).map((n) => `${n.author?.name || '—'} (${(n.created_at || '').slice(0, 10)}) : ${clip(n.body, 400)}`);
  return [
    `${project} !${mr.iid} — ${mr.title} | ${mr.state}${mr.draft ? ' (brouillon)' : ''} | ${mr.author?.name || '—'} | ${mr.source_branch} → ${mr.target_branch} | pipeline : ${mr.head_pipeline?.status || '—'} | conflits : ${mr.has_conflicts ? 'oui' : 'non'} | ${mr.web_url}`,
    mr.description ? `Description :\n${clip(mr.description, 2500)}` : '',
    talk.length ? `Discussion :\n${talk.join('\n')}` : '',
    files.length ? `Modifications (${(changes.changes || []).length} fichier(s)) :\n${files.join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}

/** Modèles de description de merge request connus de GitLab (projet, groupe ou instance), et texte par défaut du projet. Lecture seule. */
export async function mergeTemplates(settings, project) {
  const path = `/projects/${id(project)}`;
  const [list, info] = await Promise.all([gitlab(settings, `${path}/templates/merge_requests?per_page=30`).catch(() => []), gitlab(settings, path).catch(() => ({}))]);
  const read = await Promise.all((Array.isArray(list) ? list : []).slice(0, 12).map(async (t) => ({ name: t.name || t.key, text: String((await gitlab(settings, `${path}/templates/merge_requests/${encodeURIComponent(t.key || t.name)}`).catch(() => ({}))).content || '').trim().slice(0, 12000) })));
  const base = String(info.merge_requests_template || '').trim();
  return [...(base ? [{ name: 'Default', text: base.slice(0, 12000) }] : []), ...read.filter((t) => t.text && !(base && /^default$/i.test(t.name)))];
}
/** Merge request ouverte de cette branche, ou null. */
export async function openMergeRequest(settings, project, branch) {
  const [m] = await gitlab(settings, `/projects/${id(project)}/merge_requests?state=opened&source_branch=${encodeURIComponent(branch)}&per_page=1`);
  return m && m.source_branch === branch ? { title: m.title, url: m.web_url } : null;
}

/** « CLE=valeur », une par ligne, en variables de pipeline. Une ligne illisible est une erreur : rien n'est lancé sans elle. */
export function pipelineVariables(text) {
  return String(text || '').split('\n').filter((l) => l.trim()).map((l) => {
    const [, key, value] = /^\s*([A-Za-z_]\w*)\s*=(.*)$/.exec(l) || [];
    if (!key) throw new Error(`Variable « ${clip(l.trim(), 60)} » illisible : écrire CLE=valeur, une par ligne.`);
    return { key, value: value.trim() };
  });
}

/** Lance un pipeline sur une branche ou un tag (droit `api` du jeton). L'appelant l'a fait valider par l'utilisateur. */
export async function runPipeline(settings, { project, ref, variables }) {
  const [p, branch] = [project, ref].map((v) => String(v || '').trim());
  if (!p || !branch) throw new Error('Projet et branche (ou tag) sont nécessaires pour lancer un pipeline.');
  const vars = pipelineVariables(variables);
  let made;
  try {
    made = await gitlab(settings, `/projects/${id(p)}/pipeline`, { body: { ref: branch, ...(vars.length ? { variables: vars } : {}) } });
  } catch (e) {
    if (e.status === 403) throw new Error(`${e.message}. Le jeton GitLab doit avoir le droit api (un jeton read_api ne lance rien : en créer un nouveau dans les réglages), et votre compte le droit de lancer un pipeline sur cette branche.`);
    throw e;
  }
  return `Pipeline lancé : #${made.id} sur ${branch} de ${p}, ${PIPELINE[made.status] || made.status || 'en attente'} — ${made.web_url}`;
}

const MR_STATE = { opened: ['Ouverte', 'doing'], merged: ['Fusionnée', 'done'], closed: ['Fermée', 'todo'], locked: ['Verrouillée', 'todo'] };
const PIPELINE = { success: 'réussi', failed: 'en échec', running: 'en cours', pending: 'en attente', canceled: 'annulé', skipped: 'ignoré', manual: 'manuel', created: 'en attente' };
/** Une merge request pour sa carte (lib/ticketcard.js) : état, relecteurs, pipeline, dernier commentaire. Lecture seule. */
export async function readMergeRequestCard(settings, { project, iid }) {
  const path = `/projects/${id(project)}/merge_requests/${encodeURIComponent(iid)}`;
  const [mr, notes] = await Promise.all([gitlab(settings, path), gitlab(settings, `${path}/notes?sort=desc&order_by=created_at&per_page=20`).catch(() => [])]);
  const last = notes.find((n) => !n.system);
  const [status, tone] = MR_STATE[mr.state] || [mr.state, ''];
  const pipeline = mr.head_pipeline?.status;
  return {
    title: mr.title, url: mr.web_url, status: mr.draft && mr.state === 'opened' ? 'Brouillon' : status, tone,
    who: mr.assignee?.name || mr.author?.name || '', priority: '', due: '',
    facts: [(mr.reviewers || []).length && `Relecture : ${mr.reviewers.map((r) => r.name).join(', ')}`, pipeline && `Pipeline ${PIPELINE[pipeline] || pipeline}`, mr.has_conflicts && 'Conflits à résoudre'].filter(Boolean),
    comment: last ? { who: last.author?.name || '', at: (last.created_at || '').slice(0, 10), text: String(last.body || '').replace(/\s+/g, ' ').trim().slice(0, 600) } : null,
    moves: [],
  };
}
