// Hôte natif multi-système (native/platform.mjs) : PATH, recherche des exécutables et lancement des
// programmes sous Windows (simulé), sans rien changer sous macOS et Linux.
import assert from 'node:assert';
import { pathKey, extraDirs, withPath, findExe, shimTarget, cmdQuote, launchSpec } from '../../native/platform.mjs';

const winEnv = { Path: 'C:\\Windows\\system32', APPDATA: 'C:\\Users\\Léa\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\Léa\\AppData\\Local', PATHEXT: '.COM;.EXE;.BAT;.CMD' };
const home = 'C:\\Users\\Léa';

// PATH : la variable « Path » de Windows est complétée, pas doublée par un « PATH ».
assert.equal(pathKey(winEnv, 'win32'), 'Path');
const { env, dirs } = withPath(winEnv, 'win32', home);
assert.ok(!('PATH' in env), 'pas de seconde variable PATH');
assert.ok(env.Path.startsWith('C:\\Windows\\system32;C:\\Users\\Léa\\AppData\\Roaming\\npm;'), env.Path);
assert.ok(dirs.includes('C:\\Users\\Léa\\.local\\bin') && dirs.includes('C:\\Users\\Léa\\AppData\\Local\\Mia\\outils\\bin'));
// macOS / Linux : comme avant.
const posix = withPath({ PATH: '/usr/bin' }, 'linux', '/home/lea');
assert.equal(posix.env.PATH, '/usr/bin:/opt/homebrew/bin:/usr/local/bin:/home/lea/.local/bin:/home/lea/.npm-global/bin');
assert.deepEqual(extraDirs('darwin', {}, '/Users/lea').slice(0, 2), ['/opt/homebrew/bin', '/usr/local/bin']);

// Exécutables : extensions de PATHEXT sous Windows.
const files = new Set(['C:\\Users\\Léa\\AppData\\Roaming\\npm\\claude.cmd', 'C:\\Users\\Léa\\.local\\bin\\claude.exe', '/usr/local/bin/claude']);
const exists = (f) => files.has(f);
assert.equal(findExe('claude', dirs, 'win32', winEnv, exists), 'C:\\Users\\Léa\\AppData\\Roaming\\npm\\claude.cmd');
assert.equal(findExe('claude', ['C:\\Users\\Léa\\.local\\bin'], 'win32', winEnv, exists), 'C:\\Users\\Léa\\.local\\bin\\claude.exe');
assert.equal(findExe('claude', ['/usr/bin', '/usr/local/bin'], 'linux', {}, exists), '/usr/local/bin/claude');
assert.equal(findExe('absent', dirs, 'win32', winEnv, exists), '');

// Raccourci npm : le script est lancé par Node (Node refuse de lancer un .cmd sans shell).
const shim = '@ECHO off\r\nSET dp0=%~dp0\r\n"%_prog%"  "%dp0%\\node_modules\\@github\\copilot\\npm-loader.js" %*\r\n';
const read = () => shim;
assert.equal(shimTarget('C:\\npm\\copilot.cmd', read), 'C:\\npm\\node_modules\\@github\\copilot\\npm-loader.js');
let spec = launchSpec('copilot', ['--acp', '--model', 'gpt-5'], { platform: 'win32', dirs: ['C:\\npm'], env: winEnv, node: 'C:\\node\\node.exe', read, exists: (f) => f === 'C:\\npm\\copilot.cmd' });
assert.deepEqual(spec, { command: 'C:\\node\\node.exe', args: ['C:\\npm\\node_modules\\@github\\copilot\\npm-loader.js', '--acp', '--model', 'gpt-5'], shell: false });
// .cmd inconnu : cmd.exe, arguments protégés.
spec = launchSpec('C:\\Program Files\\x\\agent.cmd', ['--acp', 'a b', 'x"y'], { platform: 'win32', read: () => '@echo off' });
assert.deepEqual(spec, { command: '"C:\\Program Files\\x\\agent.cmd"', args: ['--acp', '"a b"', '"x""y"'], shell: true });
assert.equal(cmdQuote('--allow-tool=mia'), '--allow-tool=mia');
assert.equal(cmdQuote('a&b'), '"a&b"');
// .exe : lancé tel quel ; script .js (outils de Mia sous Windows) : par le Node de l'hôte, partout.
assert.deepEqual(launchSpec('claude', [], { platform: 'win32', dirs: ['C:\\Users\\Léa\\.local\\bin'], env: winEnv, exists }), { command: 'C:\\Users\\Léa\\.local\\bin\\claude.exe', args: [], shell: false });
assert.deepEqual(launchSpec('C:\\Mia\\copilot\\index.js', ['--acp'], { platform: 'win32', node: 'node.exe' }), { command: 'node.exe', args: ['C:\\Mia\\copilot\\index.js', '--acp'], shell: false });
assert.deepEqual(launchSpec('/opt/copilot/index.js', ['--acp'], { platform: 'linux', node: '/usr/bin/node' }), { command: '/usr/bin/node', args: ['/opt/copilot/index.js', '--acp'], shell: false });
// macOS / Linux : commande inchangée.
assert.deepEqual(launchSpec('copilot', ['--acp'], { platform: 'darwin' }), { command: 'copilot', args: ['--acp'], shell: false });
console.log('platform : ok');
