// Migration vers l'identifiant fixe (native/migrate-id.mjs) sur un faux dossier Chrome : stockage recopié,
// raccourcis de l'ancien identifiant et d'une Mia d'un autre ordinateur repris, autres extensions intactes.
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '../../native/migrate-id.mjs');
const REPO = realpathSync(join(dirname(SCRIPT), '..'));
const OLD = 'a'.repeat(32), GHOST = 'b'.repeat(32), OTHER = 'c'.repeat(32), NEW = 'miaaejifbjokdhceagmhfddbdpnogpop';
const root = mkdtempSync(join(tmpdir(), 'mia-migrate-'));
const chrome = join(root, 'chrome'), home = join(root, 'home');
const put = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
const bind = (extension, command_name) => ({ extension, command_name, global: false });
put(join(chrome, 'Default/Preferences'), JSON.stringify({ extensions: { commands: {
  'mac:Command+E': bind(OLD, '_execute_action'),
  'mac:Command+Shift+E': bind(GHOST, 'open-full'),
  'mac:Alt+M': bind(GHOST, '_execute_action'), // déjà pris par l'ancien identifiant : retiré
  'mac:Command+Shift+Y': bind(OTHER, '_execute_action'),
  'mac:Alt+P': bind(GHOST, 'commande-inconnue'), // pas une commande de Mia : laissée
} } }));
put(join(chrome, 'Default/Secure Preferences'), JSON.stringify({ extensions: { settings: { [OLD]: { path: REPO, location: 4 }, [OTHER]: { path: '/y', location: 4 }, [GHOST]: {}, [NEW]: { path: REPO, location: 4 } } },
  protection: { macs: { extensions: { settings: { [OLD]: 'm1', [OTHER]: 'm2', [NEW]: 'm3' } } } } }));
put(join(chrome, 'Default/Local Extension Settings', OLD, '000003.log'), 'données');
put(join(chrome, 'Default/Local Extension Settings', NEW, '000003.log'), 'installation neuve');
put(join(chrome, 'Profile 2/Preferences'), JSON.stringify({ extensions: { commands: { 'mac:Command+E': bind(OTHER, 'x') } } }));
put(join(chrome, 'NativeMessagingHosts/com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', allowed_origins: [`chrome-extension://${OLD}/`] }));

const run = (...args) => spawnSync(process.execPath, [SCRIPT, '--old', OLD, '--chrome', chrome, ...args], { env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8' });
let r = run('--dry-run');
assert.strictEqual(r.status, 0, r.stderr);
assert.strictEqual(readFileSync(join(chrome, 'Default/Local Extension Settings', NEW, '000003.log'), 'utf8'), 'installation neuve', 'essai : rien modifié');

r = run();
assert.strictEqual(r.status, 0, r.stderr);
assert.strictEqual(readFileSync(join(chrome, 'Default/Local Extension Settings', NEW, '000003.log'), 'utf8'), 'données', 'stockage recopié');
assert.ok(existsSync(join(chrome, 'Default/Local Extension Settings', OLD, '000003.log')), 'ancien stockage laissé');
const cmds = JSON.parse(readFileSync(join(chrome, 'Default/Preferences'), 'utf8')).extensions.commands;
assert.deepStrictEqual(cmds['mac:Command+E'], bind(NEW, '_execute_action'));
assert.deepStrictEqual(cmds['mac:Command+Shift+E'], bind(NEW, 'open-full'), 'raccourci de l’autre ordinateur repris');
assert.ok(!cmds['mac:Alt+M'], 'doublon retiré');
assert.strictEqual(cmds['mac:Command+Shift+Y'].extension, OTHER, 'autre extension intacte');
assert.strictEqual(cmds['mac:Alt+P'].extension, GHOST);
assert.strictEqual(JSON.parse(readFileSync(join(chrome, 'Profile 2/Preferences'), 'utf8')).extensions.commands['mac:Command+E'].extension, OTHER, 'profil sans Mia intact');
assert.ok(JSON.parse(readFileSync(join(chrome, 'NativeMessagingHosts/com.mia.host.json'), 'utf8')).allowed_origins.includes(`chrome-extension://${NEW}/`));
const [saved] = readdirSync(join(home, '.mia'));
assert.ok(existsSync(join(home, '.mia', saved, 'Default/Local Extension Settings', NEW, '000003.log')) && existsSync(join(home, '.mia', saved, 'Default/Preferences')), 'sauvegarde');
// Ancienne entrée (même dossier) retirée, empreinte comprise ; les autres gardées.
const sec = JSON.parse(readFileSync(join(chrome, 'Default/Secure Preferences'), 'utf8'));
assert.ok(!sec.extensions.settings[OLD] && !sec.protection.macs.extensions.settings[OLD], 'ancienne entrée retirée');
assert.ok(sec.extensions.settings[NEW] && sec.extensions.settings[OTHER] && sec.protection.macs.extensions.settings[OTHER] === 'm2', 'autres entrées intactes');

// Migration déjà faite (ancienne entrée encore là) : --remove-old retire l'entrée sans recopier les données.
put(join(chrome, 'Profile 3/Preferences'), JSON.stringify({ extensions: { settings: {}, commands: {} } }));
put(join(chrome, 'Profile 3/Secure Preferences'), JSON.stringify({ extensions: { settings: { [OLD]: { path: REPO, location: 4 }, [NEW]: { path: REPO, location: 4 } } } }));
put(join(chrome, 'Profile 3/Local Extension Settings', OLD, '000003.log'), 'ancien');
put(join(chrome, 'Profile 3/Local Extension Settings', NEW, '000003.log'), 'utilisé depuis');
r = run('--remove-old');
assert.strictEqual(r.status, 0, r.stderr);
assert.strictEqual(readFileSync(join(chrome, 'Profile 3/Local Extension Settings', NEW, '000003.log'), 'utf8'), 'utilisé depuis', 'données non recopiées');
assert.ok(!JSON.parse(readFileSync(join(chrome, 'Profile 3/Secure Preferences'), 'utf8')).extensions.settings[OLD], 'entrée retirée');
console.log('migrate-id: ok');
