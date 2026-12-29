// Mia à distance — profil du Chromium distant.
import { readFileSync, writeFileSync, renameSync, readlinkSync, rmSync } from 'node:fs';
import path from 'node:path';

const RELOADING = 4; // raison « rechargement en cours » de Chromium (disable_reason::DISABLE_RELOAD)

/**
 * chrome.runtime.reload() désactive l'extension, puis la réactive. Chromium arrêté entre les deux la garde désactivée dans
 * son profil : ses pages sont ensuite refusées (ERR_BLOCKED_BY_CLIENT) à chaque lancement. À appeler navigateur arrêté.
 * Seule cette raison est retirée. Rend true si le profil a été réparé.
 */
export function finishReload(profile, id) {
  const file = path.join(profile, 'Default', 'Preferences');
  let prefs;
  try { prefs = JSON.parse(readFileSync(file, 'utf8')); } catch { return false; } // profil neuf
  const ext = prefs.extensions?.settings?.[id];
  const why = ext?.disable_reasons;
  // Liste de raisons, ou somme de bits dans les versions plus anciennes.
  const left = Array.isArray(why) ? why.filter((r) => r !== RELOADING) : typeof why === 'number' ? why & ~RELOADING : why;
  if (!ext || (Array.isArray(why) ? left.length === why.length : left === why)) return false;
  if (Array.isArray(left) ? left.length : left) ext.disable_reasons = left;
  else { delete ext.disable_reasons; if (ext.state === 0) ext.state = 1; }
  writeFileSync(`${file}.mia`, JSON.stringify(prefs), { mode: 0o600 });
  renameSync(`${file}.mia`, file);
  return true;
}

/**
 * Machine arrêtée net : Chromium n'a pas retiré le verrou de son profil. Au réveil, il refuse de démarrer (code 21) si la
 * machine a changé de nom, ou croit le profil pris si le numéro a été réutilisé. Le verrou n'est gardé que si un
 * programme lancé sur ce profil porte bien ce numéro. Rend true si un verrou périmé a été retiré.
 */
export function clearStaleLock(profile, commandOf = (pid) => readFileSync(`/proc/${pid}/cmdline`, 'utf8')) {
  let pid;
  try { pid = /-(\d+)$/.exec(readlinkSync(path.join(profile, 'SingletonLock')))?.[1]; } catch { return false; } // pas de verrou
  try { if (pid && commandOf(pid).includes(`--user-data-dir=${profile}`)) return false; } catch { /* plus de programme à ce numéro */ }
  for (const f of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) rmSync(path.join(profile, f), { force: true });
  return true;
}
