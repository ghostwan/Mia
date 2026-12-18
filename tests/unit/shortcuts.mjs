// Raccourcis perdus : comparés à ceux vus auparavant ; absence de raccourci pour ouvrir Mia signalée.
import assert from 'node:assert';
const { shortcutAudit } = await import('../../lib/shortcuts.js');
const cmd = (name, shortcut = '', description = name) => ({ name, shortcut, description });
const now = [cmd('_execute_action', '⌘E'), cmd('open-todo', '', 'Afficher ma liste de tâches'), cmd('toggle-tabbar')];
let r = shortcutAudit(now, { _execute_action: '⌘E', 'open-todo': '⌘Y' });
assert.deepStrictEqual(r.lost.map((l) => `${l.name}:${l.was}`), ['open-todo:⌘Y'], 'raccourci perdu');
assert.deepStrictEqual(r.seen, { _execute_action: '⌘E', 'open-todo': '⌘Y' }, 'gardé tant qu’il reste perdu');
assert.deepStrictEqual(shortcutAudit(now, {}).lost, [], 'jamais posé : rien à signaler');
r = shortcutAudit([cmd('_execute_action')], {});
assert.deepStrictEqual(r.lost.map((l) => l.name), ['_execute_action'], 'pas de raccourci pour ouvrir Mia');
assert.deepStrictEqual(shortcutAudit([cmd('_execute_action')], {}, { ignoreMain: true }).lost, [], 'ignoré');
console.log('shortcuts : OK');
