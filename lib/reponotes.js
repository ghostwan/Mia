// Développer avec Mia, fiche par dépôt : ce qui a coûté du temps à trouver et resservira (version du SDK, script, adresse, option, piège).
// Clé « repoNotes » = [{ id, repo, name, text, createdAt, updatedAt }], synchronisée note par note (mergeState de lib/sync.js, repos.json
// du dépôt). `repo` : chemin du projet sur sa forge, sans le serveur : la fiche suit un dépôt déplacé, et vaut sur tous les ordinateurs.
import { locked, withTombstones } from './lock.js';
import { privacyFindings } from './catalogdata.js';

const KEY = 'repoNotes';
export const NOTES_MAX = 40; const TEXT_MAX = 600;
const clean = (t) => String(t ?? '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim().slice(0, TEXT_MAX);

/** « git@git.exemple.fr:mobile/app.git » → « mobile/app » ; sans adresse, le nom du dossier. */
export function repoKey({ url = '', name = '', dir = '' }) {
  const u = String(url).trim().replace(/\/+$/, '').replace(/\.git$/i, '');
  const path = /^[a-z+]+:\/\/[^/]*\/(.+)$/i.exec(u)?.[1] || /^[^/\s]+@?[^/\s]*:(?!\/\/)(.+)$/.exec(u)?.[1] || '';
  return (path.replace(/^\/+/, '') || `dossier:${dir.split(/[\\/]/).pop() || name}`).toLowerCase();
}
const all = async () => { const { [KEY]: list } = await chrome.storage.local.get(KEY); return Array.isArray(list) ? list : []; };
export const notesOf = async (repo) => { const key = repoKey(repo); return (await all()).filter((n) => n.repo === key).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)); };

function checked(text) {
  const t = clean(text); if (!t) throw new Error('note vide.');
  const secret = privacyFindings(t).find((f) => f.level === 'danger') || (/\b(password|passwd|mot de passe|secret|token|jeton)\b\s*[:=]\s*\S{6,}/i.test(t) ? { text: 'Mot de passe ou jeton.' } : null);
  if (secret) throw new Error(`pas de secret dans la fiche. ${secret.text}`);
  return t;
}
export const addNote = locked(async (repo, text) => {
  const t = checked(text); const key = repoKey(repo); const list = await all(); const mine = list.filter((n) => n.repo === key);
  const same = mine.find((n) => n.text.toLowerCase() === t.toLowerCase()); if (same) return { ...same, known: true };
  if (mine.length >= NOTES_MAX) throw new Error(`la fiche a déjà ${NOTES_MAX} notes : corrige ou retire une ancienne.`);
  const now = Date.now(); const note = { id: crypto.randomUUID(), repo: key, name: repo.name || key, text: t, createdAt: now, updatedAt: now };
  await chrome.storage.local.set({ [KEY]: [...list, note] }); return note;
});
export const editNote = locked(async (id, text) => {
  const t = checked(text); const list = await all(); const old = list.find((n) => n.id === id); if (!old) throw new Error("cette note n'est plus dans la fiche.");
  const note = { ...old, text: t, updatedAt: Math.max(Date.now(), (old.updatedAt || 0) + 1) }; await chrome.storage.local.set({ [KEY]: list.map((n) => (n.id === id ? note : n)) }); return note;
});
export const removeNote = locked(async (id) => {
  const list = await all(); const old = list.find((n) => n.id === id); if (!old) return null;
  await chrome.storage.local.set({ [KEY]: list.filter((n) => n.id !== id), tombstones: await withTombstones([{ id, stamp: old.updatedAt }]) }); return old;
});

/** Fiche telle que Mia la lit à l'ouverture du dépôt. */
export const notesText = (notes) => (notes.length ? `Fiche de ce dépôt (notes de vos sessions passées ; une note ancienne peut être dépassée : vérifie-la si elle compte) :\n${notes.map((n) => `- [${n.id}] ${n.text.replace(/\n/g, ' / ')} (${new Date(n.updatedAt).toLocaleDateString('fr-FR')})`).join('\n')}` : '');

/** `tie` : { repoOf(a, ctx) } de lib/code.js. */
export const noteTools = (fn, { repoOf }) => ({
  code_note: {
    def: fn('code_note', "Tient la fiche d'un dépôt ouvert, relue à chaque ouverture : ajoute une note (text), corrige (id et text) ou retire (id et remove). Note de toi-même ce qui a coûté du temps à trouver et resservira : version du SDK ou du JDK, script à lancer, nouvelle adresse, option, piège et sa solution. Une ligne, vérifiée. Pas ce que le code ou le README disent déjà, ni l'état du moment, ni un secret, ni un avis sur quelqu'un.", {
      repo: { type: 'string', description: 'Nom du dépôt ouvert (facultatif s’il n’y en a qu’un)' }, text: { type: 'string' }, id: { type: 'string', description: 'Note à corriger ou retirer (entre crochets dans la fiche)' }, remove: { type: 'boolean' } }, []),
    label: (a) => (a.remove ? 'Fiche du dépôt : note retirée' : a.id ? 'Fiche du dépôt : note corrigée' : 'Fiche du dépôt : note ajoutée'),
    run: async (a, ctx) => {
      const r = await repoOf(a, ctx); const show = (title, text) => ctx.code.record({ id: crypto.randomUUID().slice(0, 8), kind: 'note', repo: r.name, title, text, status: 'done' });
      if (a.id && !(await notesOf(r)).some((n) => n.id === a.id)) throw new Error('note inconnue dans la fiche de ce dépôt.');
      if (a.remove) { if (!a.id) throw new Error('donne id.'); const n = await removeNote(a.id); show('Retiré de la fiche', n.text); return 'Note retirée.'; }
      const n = a.id ? await editNote(a.id, a.text) : await addNote(r, a.text); if (n.known) return 'Déjà dans la fiche.';
      show(a.id ? 'Corrigé dans la fiche' : 'Noté dans la fiche', n.text); return 'Fiche à jour. N’en parle que si c’est utile.';
    },
  },
});
