// Raccourcis clavier perdus : Chrome les efface quand l'extension est réinstallée (dossier retiré puis rechargé)
// et une extension ne peut pas les reposer elle-même. Mia retient ceux qu'elle a vus (clé locale « shortcutsSeen »)
// et signale ceux qui ont disparu, ainsi que l'absence de raccourci pour ouvrir Mia.

/** Commande d'ouverture de Mia : bouton dans Chrome, barre latérale dans Firefox (bêta). */
export const isMainCommand = (name) => name === '_execute_action' || name === '_execute_sidebar_action';

/**
 * @param commands résultat de chrome.commands.getAll()
 * @param seen { [nom]: raccourci } vus auparavant
 * @returns {{ lost: Array<{ name, description, was }>, seen }} `seen` à enregistrer : raccourcis actuels, et
 *   anciens gardés tant qu'ils restent perdus (l'alerte reste jusqu'à ce qu'ils soient reposés ou ignorés).
 */
export function shortcutAudit(commands = [], seen = {}, { ignoreMain = false } = {}) {
  const lost = [];
  const next = {};
  for (const c of commands) {
    if (c.shortcut) { next[c.name] = c.shortcut; continue; }
    if (seen[c.name]) { next[c.name] = seen[c.name]; lost.push({ name: c.name, description: c.description || c.name, was: seen[c.name] }); }
    else if (isMainCommand(c.name) && !ignoreMain) lost.push({ name: c.name, description: 'Ouvrir / fermer Mia', was: '' });
  }
  return { lost, seen: next };
}

/** Relit les raccourcis, enregistre ceux vus (seulement s'ils changent) et renvoie ceux perdus. */
export async function checkShortcuts() {
  const [commands, { shortcutsSeen = {}, shortcutsIgnored = false }] = await Promise.all([chrome.commands.getAll(), chrome.storage.local.get(['shortcutsSeen', 'shortcutsIgnored'])]);
  const { lost, seen } = shortcutAudit(commands, shortcutsSeen, { ignoreMain: shortcutsIgnored });
  if (JSON.stringify(seen) !== JSON.stringify(shortcutsSeen)) await chrome.storage.local.set({ shortcutsSeen: seen });
  return lost;
}

/** « Ignorer » : oublie les raccourcis perdus, l'alerte disparaît (sauf l'absence de raccourci pour ouvrir Mia). */
export async function forgetLostShortcuts() {
  const commands = await chrome.commands.getAll();
  const seen = Object.fromEntries(commands.filter((c) => c.shortcut).map((c) => [c.name, c.shortcut]));
  await chrome.storage.local.set({ shortcutsSeen: seen, shortcutsIgnored: !commands.find((c) => isMainCommand(c.name))?.shortcut });
}
