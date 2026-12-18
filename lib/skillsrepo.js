// Dépôt de skills : un dépôt git privé (cloné sur la machine) partagé avec les clients Copilot.
// Mia lit ses skills par l'hôte natif (git pull avec les identifiants git de l'utilisateur, sans jeton dans
// l'extension) et peut y écrire un skill : commit + push, toujours après validation de l'utilisateur.
// Les skills lus sont gardés en cache local (clé « repoSkills »), non synchronisé : la source, c'est le dépôt.

const HOST = 'com.mia.host';
const INSTALL = "L'hôte natif de Mia n'est pas installé : installez les outils de Mia (Réglages → Modèle → Copilot CLI / Claude Code : installateur ou script native/install.sh).";
const STALE = 3600000; // au-delà d'une heure, le panneau relit le dépôt à son ouverture

/** Échange unique avec l'hôte natif : message { [kind]: req }, réponse { [kind + 'Result']: … }. */
export function hostRequest(kind, req, timeout = 60000) {
  return new Promise((resolve, reject) => {
    let port;
    try { port = chrome.runtime.connectNative(HOST); } catch (e) { reject(new Error(`${INSTALL} (${e.message})`)); return; }
    let done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); try { port.disconnect(); } catch { /* déjà fermé */ } fn(v); };
    const timer = setTimeout(() => finish(reject, new Error("L'hôte natif ne répond pas.")), timeout);
    port.onMessage.addListener((m) => {
      const r = m[`${kind}Result`];
      if (!r) return;
      if (r.ok) finish(resolve, r); else finish(reject, new Error(r.error));
    });
    port.onDisconnect.addListener(() => {
      const reason = chrome.runtime.lastError?.message || '';
      finish(reject, new Error(/not found|forbidden/i.test(reason) ? INSTALL : `Liaison avec l'hôte natif interrompue. ${reason}`.trim()));
    });
    port.postMessage({ [kind]: req });
  });
}

const repoDir = (settings) => (settings?.skillsRepo?.dir || '').trim();

async function store(dir, skills) {
  const clean = skills.map(({ id, name, description, prompt, context, path }) => ({ id, name, description, prompt, ...(context ? { context } : {}), path }));
  await chrome.storage.local.set({ repoSkills: { dir, at: Date.now(), skills: clean } });
  return clean;
}

/** Skills du dépôt en cache, s'ils correspondent au dossier réglé. */
export async function cachedRepoSkills(settings) {
  const dir = repoDir(settings);
  if (!dir) return [];
  const { repoSkills } = await chrome.storage.local.get('repoSkills');
  return repoSkills?.dir === dir ? repoSkills.skills || [] : [];
}

/**
 * Relit le dépôt (après un git pull si demandé) et met le cache à jour.
 * @returns {Promise<{skills: object[], pulled?: string}>}
 */
export async function refreshRepoSkills(settings, { pull = false } = {}) {
  const dir = repoDir(settings);
  if (!dir) return { skills: [] };
  const r = await hostRequest('skills', { op: pull ? 'pull' : 'list', repo: dir });
  return { skills: await store(dir, r.skills || []), pulled: r.pulled };
}

/** À l'ouverture du panneau : relit le dépôt si le cache date (une erreur n'empêche rien). */
export async function refreshRepoSkillsIfStale(settings) {
  const dir = repoDir(settings);
  if (!dir) return false;
  const { repoSkills } = await chrome.storage.local.get('repoSkills');
  if (repoSkills?.dir === dir && Date.now() - (repoSkills.at || 0) < STALE) return false;
  try { await refreshRepoSkills(settings, { pull: true }); } catch {
    try { await refreshRepoSkills(settings); } catch { return false; }
  }
  return true;
}

/**
 * Écrit un skill dans le dépôt (crée ou remplace son SKILL.md), puis commit et push.
 * À n'appeler qu'après validation explicite de l'utilisateur.
 */
export async function saveRepoSkill(settings, skill) {
  const dir = repoDir(settings);
  if (!dir) throw new Error("Aucun dépôt de skills n'est réglé (Réglages → Mémoire & skills).");
  const r = await hostRequest('skills', { op: 'save', repo: dir, skill });
  await store(dir, r.skills || []);
  return r;
}

/** Phrase de compte rendu d'une écriture dans le dépôt. */
export function saveSummary(r, id) {
  if (r.unchanged) return `Le skill « ${id} » est déjà à jour dans le dépôt (${r.path}).`;
  const what = `${r.created ? 'Skill créé' : 'Skill mis à jour'} : ${r.path}, commit fait`;
  return r.pushed ? `${what} et poussé sur GitHub.` : `${what}, mais le push a échoué : ${r.pushError || 'raison inconnue'}. Le commit reste local ; poussez-le depuis le dossier du dépôt.`;
}
