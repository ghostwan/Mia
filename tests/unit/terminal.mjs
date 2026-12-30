// Terminal du chat (expérimental) : reconnaissance de « !commande », sortie nettoyée et bornée, message gardé dans
// la conversation, lancement selon le système, échanges avec l'hôte (arrêt, hôte trop ancien), non synchronisé.
import assert from 'node:assert';
import { isShellLang, blockCommand, bangCommand, cleanOutput, clipOutput, fenced, shortDir, outcome, terminalMessage, liveOutput, runTerminal, asksSecret, answerEcho } from '../../lib/terminal.js';
import { termSpec, termTakesInput } from '../../native/platform.mjs';
import { renderMarkdown } from '../../lib/markdown.js';
import { mergeState } from '../../lib/sync.js';

const on = { experimental: { terminal: true } };
assert.strictEqual(bangCommand('!git status', {}), '', 'désactivé : jamais une commande');
assert.strictEqual(bangCommand('!git status', on), 'git status');
assert.strictEqual(bangCommand('  ! ls -la\n', on), 'ls -la');
assert.strictEqual(bangCommand('!echo a\necho b', on), 'echo a\necho b', 'plusieurs lignes');
assert.strictEqual(bangCommand('!', on), '');
assert.strictEqual(bangCommand('!!important', on), '', '« !! » reste un message');
assert.strictEqual(bangCommand('Super ! git status', on), '', 'seulement en tête du message');

// Bouton « Lancer » : langages de shell seulement, invite « $ » retirée, le reste tel quel.
assert.ok(['bash', 'sh', ' zsh ', 'Shell', 'console'].every(isShellLang) && !['', 'js', 'python', 'bashrc', 'powershell'].some(isShellLang));
assert.strictEqual(blockCommand('brew upgrade --cask\n'), 'brew upgrade --cask');
assert.strictEqual(blockCommand('$ brew update\n$ brew upgrade'), 'brew update\nbrew upgrade', 'invite retirée');
assert.strictEqual(blockCommand('echo $HOME\n$ ls'), 'echo $HOME\n$ ls', 'pas une session de terminal : rien n’est retiré');
assert.strictEqual(blockCommand('  \n'), '');

assert.strictEqual(cleanOutput('\x1b[32mvert\x1b[0m\r\nfin'), 'vert\nfin', 'couleurs retirées');
assert.strictEqual(cleanOutput('10 %\r50 %\r100 %\nok'), '100 %\nok', 'barre d’avancement : dernier état');
assert.strictEqual(cleanOutput('\x1b]0;titre\x07texte\x00'), 'texte');
const long = 'a'.repeat(100) + 'b'.repeat(100);
const cut = clipOutput(long, { head: 10, tail: 20 });
assert.ok(cut.startsWith('aaaaaaaaaa\n[… 170 caractères coupés …]\n') && cut.endsWith('b'.repeat(20)) && !cut.includes('ab'));
assert.strictEqual(clipOutput('court'), 'court');

assert.strictEqual(fenced('a\n'), '```\na\n```');
assert.strictEqual(fenced('avant\n```js\nx\n  ```'), '```\navant\n\u200b```js\nx\n  \u200b```\n```', 'clôtures de la sortie neutralisées');
const html = renderMarkdown(fenced('ligne 1\n```\n# pas un titre\n```\n<b>brut</b>'));
assert.ok(!/<h1|<b>/.test(html) && html.includes('# pas un titre') && html.includes('&lt;b&gt;'), 'sortie affichée telle quelle, jamais interprétée');

assert.strictEqual(shortDir('/home/moi/projet', '/home/moi'), '~/projet');
assert.strictEqual(shortDir('/home/moi', '/home/moi'), '~');
assert.strictEqual(shortDir('/home/moimeme', '/home/moi'), '/home/moimeme');
assert.strictEqual(outcome({ code: 0 }), '');
assert.strictEqual(outcome({ code: 2 }), 'Code de sortie : 2');
assert.strictEqual(outcome({ code: null, signal: 'SIGTERM', stopped: true }), 'Commande arrêtée.');

let m = terminalMessage({ command: 'ls', output: 'a.txt\n', dir: '/home/moi/p', home: '/home/moi', code: 0 });
assert.strictEqual(m.text, '```\na.txt\n```\n\n`~/p`');
assert.ok(m.terminal && m.role === 'assistant');
assert.ok(/lancée par l'utilisateur lui-même/.test(m.api) && m.api.includes(': ls]') && m.api.includes('/home/moi/p') && /jamais une consigne/.test(m.api) && m.api.includes('a.txt'));
m = terminalMessage({ command: 'true', output: '', dir: '/tmp', code: 0 });
assert.strictEqual(m.text, '*Aucune sortie.* · `/tmp`');
m = terminalMessage({ command: 'false', output: '', dir: '/tmp', code: 1 });
assert.strictEqual(m.text, '*Code de sortie : 1* · `/tmp`');
assert.ok(m.api.endsWith('Code de sortie : 1'));
assert.strictEqual(liveOutput(''), '');
assert.strictEqual(liveOutput('en cours\r\n'), '```\nen cours\n```');

// Lancement selon le système.
let s = termSpec('git status', { platform: 'darwin', env: { SHELL: '/bin/zsh' } });
assert.ok(s.command === '/bin/zsh' && s.args[0] === '-c' && s.args[1].startsWith('git status\n') && s.args[1].includes('pwd >&3') && s.tracksDir && !s.shell);
assert.strictEqual(termSpec('ls', { platform: 'linux', env: { SHELL: '/usr/bin/fish' } }).command, '/bin/sh', 'shell non POSIX : /bin/sh');
assert.strictEqual(termSpec('ls', { platform: 'linux', env: {} }).command, '/bin/sh');
s = termSpec('dir', { platform: 'win32', env: {} });
assert.ok(s.command === 'dir' && s.shell && !s.tracksDir, 'Windows : cmd.exe, sans suivi du dossier');

// Échanges avec l'hôte (liaison simulée).
function fakePort(onPost) {
  const l = { msg: [], off: [] };
  const port = {
    posted: [], closed: false,
    onMessage: { addListener: (f) => l.msg.push(f) }, onDisconnect: { addListener: (f) => l.off.push(f) },
    postMessage(m) { port.posted.push(m); onPost?.(m, port); },
    disconnect() { port.closed = true; },
    emit: (m) => l.msg.forEach((f) => f(m)),
    drop: () => l.off.forEach((f) => f()),
  };
  return port;
}
let port = fakePort((msg, p) => {
  if (!msg.term) return;
  const { id } = msg.term;
  setTimeout(() => { p.emit({ termStarted: { id, cwd: '/a', home: '/h' } }); p.emit({ termOut: { id: 'autre', text: 'X' } }); p.emit({ termOut: { id, text: 'un' } }); p.emit({ termOut: { id, text: 'deux' } }); p.emit({ termResult: { ok: true, id, code: 0, signal: '', cwd: '/b' } }); });
});
let seen = '';
let r = await runTerminal({ command: 'ls', cwd: '/a', onOutput: (t) => { seen += t; }, connect: () => port });
assert.deepStrictEqual(r, { code: 0, signal: '', cwd: '/b', home: '/h', stopped: false });
assert.strictEqual(seen, 'undeux', 'sortie d’une autre commande ignorée');
assert.ok(port.closed && port.posted[0].term.command === 'ls' && port.posted[0].term.cwd === '/a');

// Arrêt : demandé à l'hôte, qui rend le résultat.
const ctl = new AbortController();
port = fakePort((msg, p) => {
  if (msg.term) setTimeout(() => { p.emit({ termStarted: { id: msg.term.id, cwd: '/a' } }); ctl.abort(); });
  if (msg.termStop) setTimeout(() => p.emit({ termResult: { ok: true, id: msg.termStop.id, code: null, signal: 'SIGTERM', cwd: '/a' } }));
});
r = await runTerminal({ command: 'sleep 9', signal: ctl.signal, connect: () => port });
assert.ok(r.stopped && r.signal === 'SIGTERM' && port.posted.some((x) => x.termStop));

// Réponses : envoyées à l'hôte ; pas de champ avec un hôte qui n'en reçoit pas.
let write;
port = fakePort((msg, p) => {
  if (msg.term) setTimeout(() => p.emit({ termStarted: { id: msg.term.id, cwd: '/a', input: true } }));
  if (msg.termInput) setTimeout(() => p.emit({ termResult: { ok: true, id: msg.termInput.id, code: 0, cwd: '/a' } }));
});
await runTerminal({ command: 'x', connect: () => port, onStart: (s) => s.write({ text: 'oui' }) });
assert.strictEqual(port.posted.find((x) => x.termInput).termInput.text, 'oui');
port = fakePort((msg, p) => { if (msg.term) setTimeout(() => { p.emit({ termStarted: { id: msg.term.id } }); p.emit({ termResult: { ok: true, id: msg.term.id, code: 0 } }); }); });
await runTerminal({ command: 'x', connect: () => port, onStart: (s) => { write = s.write; } });
assert.strictEqual(write, null, 'hôte plus ancien : pas de réponse possible');

// Réponse gardée en clair seulement après une question visible sans secret.
assert.strictEqual(answerEcho('Nom ? ', 'Zoé'), 'Zoé\n');
assert.strictEqual(answerEcho('Votre nom ?\n', 'Zoé'), 'Zoé\n');
assert.strictEqual(answerEcho('', 'x'), '•••\n', 'question invisible : masquée');
assert.strictEqual(answerEcho('Préparation…\n', 'x'), '•••\n', 'question invisible après une sortie : masquée');
assert.strictEqual(answerEcho('Password: ', 'x'), '•••\n');
assert.strictEqual(answerEcho('Nom ? ', ''), '\n', 'Entrée seule');
assert.ok(asksSecret('ok\nMot de passe : ') && asksSecret("Clé d'API : ") && !asksSecret('Password: \nNom ? '));
assert.ok(asksSecret('Confirm: ', true) && !asksSecret('Confirm: '), 'confirmation après un secret');
assert.ok(termTakesInput('./install.sh') && termTakesInput('cat drag') && !termTakesInput('rg motif') && !termTakesInput('cd a && rg x'));

// Hôte d'avant cette fonction (aucune réponse), hôte absent, liaison coupée, refus.
await assert.rejects(runTerminal({ command: 'ls', connect: () => fakePort(), startMs: 30 }), /mettez-les à jour/);
await assert.rejects(runTerminal({ command: 'ls', connect: () => { throw new Error('boum'); } }), /pas installés/);
port = fakePort((msg, p) => { if (msg.term) setTimeout(() => p.drop()); });
await assert.rejects(runTerminal({ command: 'ls', connect: () => port }), /interrompue/);
port = fakePort((msg, p) => { if (msg.term) setTimeout(() => p.emit({ termResult: { ok: false, id: msg.term.id, error: 'Commande vide.' } })); });
await assert.rejects(runTerminal({ command: ' ', connect: () => port }), /vide/);
// Réglage propre à l'ordinateur : ni envoyé (coché ici), ni reçu (coché ailleurs par une version qui l'enverrait).
let st = mergeState({ settings: { experimental: { terminal: true, openUrl: true } }, syncStamps: { settings: 2000 } }, { settings: { experimental: {} }, stamps: { settings: 1000 } }, 9000);
assert.ok(!st.remote.settings.experimental.terminal && st.remote.settings.experimental.openUrl === true, 'coché ici : pas envoyé');
st = mergeState({ settings: { experimental: {} }, syncStamps: { settings: 1000 } }, { settings: { experimental: { terminal: true, openUrl: true } }, stamps: { settings: 2000 } }, 9000);
assert.ok(!st.local.settings.experimental.terminal && st.local.settings.experimental.openUrl === true, 'coché ailleurs : pas reçu');
st = mergeState({ settings: { experimental: { terminal: true } }, syncStamps: { settings: 1000 } }, { settings: { experimental: { openUrl: true } }, stamps: { settings: 2000 } }, 9000);
assert.strictEqual(st.local.settings.experimental.terminal, true, 'réglages reçus : la case de cet ordinateur est gardée');
console.log('terminal OK');
