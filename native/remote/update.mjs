// Mia à distance — mise à jour depuis le téléphone : le dépôt où tourne le serveur avance sur sa branche
// (avance rapide seulement, jamais de fusion ni d'écrasement), puis le serveur se relance sur le nouveau code.
import { execFile } from 'node:child_process';

const git = (cwd, args, timeout = 60000) => new Promise((resolve) => {
  execFile('git', args, { cwd, timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (error, stdout, stderr) => resolve({ ok: !error, out: String(stdout).trim(), err: String(stderr).trim() }));
});

/** @param {{ dir: string, log: (...a: any[]) => void }} o dossier du dépôt de Mia */
export function createUpdater({ dir, log }) {
  let checked = 0; let state = { available: false, behind: 0 };
  /** Y a-t-il du nouveau sur la branche suivie ? Le dépôt distant est consulté au plus toutes les dix minutes. */
  async function status(force = false) {
    if (!force && Date.now() - checked < 600000) return state;
    checked = Date.now();
    const branch = (await git(dir, ['rev-parse', '--abbrev-ref', 'HEAD'])).out;
    const head = (await git(dir, ['rev-parse', '--short', 'HEAD'])).out;
    if (!branch || branch === 'HEAD') { state = { available: false, behind: 0, head, reason: 'Le dépôt n\'est sur aucune branche.' }; return state; }
    const fetched = await git(dir, ['fetch', '--quiet', 'origin', branch]);
    if (!fetched.ok) { state = { available: false, behind: 0, branch, head, reason: 'Dépôt distant injoignable.' }; return state; }
    const behind = Number((await git(dir, ['rev-list', '--count', 'HEAD..FETCH_HEAD'])).out) || 0;
    const ahead = Number((await git(dir, ['rev-list', '--count', 'FETCH_HEAD..HEAD'])).out) || 0;
    const dirty = !!(await git(dir, ['status', '--porcelain', '--untracked-files=no'])).out;
    // Branche qui a divergé ou fichiers modifiés sur place : rien n'est touché, à régler dans le terminal.
    const reason = ahead ? 'Le dépôt a des commits locaux : mise à jour à faire dans le terminal.' : dirty ? 'Des fichiers sont modifiés sur place : mise à jour à faire dans le terminal.' : '';
    const title = behind ? (await git(dir, ['log', '-1', '--format=%s', 'FETCH_HEAD'])).out.slice(0, 120) : '';
    state = { available: behind > 0 && !reason, behind, branch, head, title, reason: behind ? reason : '' };
    return state;
  }
  /** Avance la branche. Rend { ok, message } ; au serveur de se relancer ensuite. */
  async function apply() {
    const s = await status(true);
    if (!s.available) return { ok: false, message: s.reason || 'Mia est déjà à jour.' };
    const merged = await git(dir, ['merge', '--ff-only', '--quiet', 'FETCH_HEAD']);
    if (!merged.ok) return { ok: false, message: `Mise à jour refusée par git : ${merged.err.split('\n')[0]}` };
    checked = 0;
    log(`Mia mise à jour (${s.behind} commit${s.behind > 1 ? 's' : ''}, ${s.head} → ${(await git(dir, ['rev-parse', '--short', 'HEAD'])).out}).`);
    return { ok: true, message: 'Mia est à jour, elle redémarre.' };
  }
  return { status, apply };
}
