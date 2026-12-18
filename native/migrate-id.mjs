#!/usr/bin/env node
// Migration de Mia vers son identifiant fixe (1.133) : une copie du dépôt chargée sans « key » avait un
// identifiant dérivé de son chemin, différent sur chaque ordinateur, et Chrome Sync mélangeait les raccourcis
// clavier des deux. À lancer Chrome fermé, une fois Mia rechargée avec la « key » (nouvel identifiant installé).
// Pour chaque profil Chrome :
//   - le stockage de l'extension (Local Extension Settings/<ancien>) est recopié sur le nouvel identifiant ;
//   - les raccourcis de l'ancien identifiant, et ceux laissés par Mia d'un autre ordinateur, passent au nouveau ;
//   - l'hôte natif autorise le nouvel identifiant.
//   - l'ancienne entrée (même dossier) est retirée : chargée elle aussi, elle prendrait le nouvel identifiant à
//     la place de la nouvelle et Chrome retirerait Mia à la réouverture du profil. Ses données restent sur le disque.
// Tout ce qui est modifié est d'abord sauvegardé dans ~/.mia/migration-id-<date>/.
// Usage : node native/migrate-id.mjs [--old <id>] [--chrome <dossier>] [--dry-run]
//   --remove-old : retire seulement l'ancienne entrée (migration déjà faite : les données ne sont pas recopiées).
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : ''; };
const dry = process.argv.includes('--dry-run');
const removeOnly = process.argv.includes('--remove-old');
const toId = (buf) => [...createHash('sha256').update(buf).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');

const repo = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '..'));
const manifest = JSON.parse(readFileSync(join(repo, 'manifest.json'), 'utf8'));
if (!manifest.key) { console.error('manifest.json sans « key » : mettez Mia à jour (git pull) avant la migration.'); process.exit(1); }
const NEW = toId(Buffer.from(manifest.key, 'base64'));
const OLD = arg('--old') || toId(repo);
const MIA_COMMANDS = new Set(Object.keys(manifest.commands || {}));
const chrome = arg('--chrome') || (platform() === 'darwin' ? join(homedir(), 'Library/Application Support/Google/Chrome')
  : platform() === 'win32' ? join(process.env.LOCALAPPDATA || '', 'Google/Chrome/User Data') : join(homedir(), '.config/google-chrome'));

// Dossier donné (--chrome) : pas celui du Chrome ouvert, la vérification ne s'applique pas.
const running = !arg('--chrome') && (platform() === 'darwin' ? spawnSync('pgrep', ['-x', 'Google Chrome']).status === 0
  : platform() === 'win32' ? /chrome\.exe/i.test(spawnSync('tasklist', ['/FI', 'IMAGENAME eq chrome.exe']).stdout?.toString() || '')
    : spawnSync('pgrep', ['-x', 'chrome']).status === 0);
if (running && !dry) { console.error('Chrome est ouvert : quittez-le complètement (⌘Q sur Mac), puis relancez ce script.'); process.exit(1); }
if (!existsSync(chrome)) { console.error(`Dossier de Chrome introuvable : ${chrome} (option --chrome).`); process.exit(1); }

console.log(`Ancien identifiant : ${OLD}\nNouvel identifiant : ${NEW}${dry ? '\n(essai : rien n\'est modifié)' : ''}`);
if (OLD === NEW) { console.log('Rien à migrer.'); process.exit(0); }
const backup = join(homedir(), '.mia', `migration-id-${new Date().toISOString().replace(/[:.]/g, '-')}`);
const save = (src, rel) => { if (dry || !existsSync(src)) return; mkdirSync(dirname(join(backup, rel)), { recursive: true }); cpSync(src, join(backup, rel), { recursive: true }); };

let migrated = 0;
const profiles = readdirSync(chrome, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(chrome, d.name, 'Preferences'))).map((d) => d.name);
for (const name of profiles) {
  const dir = join(chrome, name);
  const lines = [];
  const prefsFile = join(dir, 'Preferences'), secureFile = join(dir, 'Secure Preferences');
  const prefs = JSON.parse(readFileSync(prefsFile, 'utf8'));
  const secure = (() => { try { return JSON.parse(readFileSync(secureFile, 'utf8')); } catch { return {}; } })();
  const entry = (id) => ({ ...prefs.extensions?.settings?.[id], ...secure.extensions?.settings?.[id] });
  const oldHere = !!(entry(OLD).path || entry(OLD).location);
  // Stockage de l'extension (chrome.storage.local : réglages, conversations, to-do…).
  const from = join(dir, 'Local Extension Settings', OLD);
  const to = join(dir, 'Local Extension Settings', NEW);
  if (!removeOnly && oldHere && existsSync(from)) {
    save(from, `${name}/Local Extension Settings/${OLD}`);
    save(to, `${name}/Local Extension Settings/${NEW}`);
    if (!dry) { rmSync(to, { recursive: true, force: true }); cpSync(from, to, { recursive: true }); }
    lines.push('données de Mia recopiées');
    migrated++;
  }
  // Raccourcis : ceux de l'ancien identifiant, et ceux d'une Mia absente de ce profil (autre ordinateur, via Chrome Sync).
  // Extension présente dans ce profil (une entrée vide peut rester d'une extension d'un autre ordinateur).
  const installed = new Set(Object.entries({ ...prefs.extensions?.settings, ...secure.extensions?.settings })
    .filter(([, v]) => v && (v.path || v.location)).map(([id]) => id));
  const commands = prefs.extensions?.commands;
  let prefsChanged = false;
  if (commands && (installed.has(OLD) || existsSync(from))) {
    const ours = (c) => c.extension === OLD || (c.extension !== NEW && !installed.has(c.extension) && MIA_COMMANDS.has(c.command_name));
    const taken = new Set();
    let changed = 0;
    // Ancien identifiant d'abord (raccourcis de cet ordinateur), puis ceux venus d'ailleurs pour une commande encore libre.
    const order = Object.entries(commands).filter(([, c]) => ours(c)).sort(([, a], [, b]) => (b.extension === OLD) - (a.extension === OLD));
    for (const [, c] of Object.entries(commands)) if (c.extension === NEW) taken.add(c.command_name);
    for (const [accel, c] of order) {
      if (taken.has(c.command_name)) { delete commands[accel]; changed++; continue; }
      commands[accel] = { ...c, extension: NEW };
      taken.add(c.command_name);
      changed++;
    }
    if (changed) {
      prefsChanged = true;
      const mine = Object.entries(commands).filter(([, c]) => c.extension === NEW).map(([k, c]) => `${c.command_name} = ${k.replace(/^\w+:/, '')}`);
      lines.push(`raccourcis : ${mine.length ? [...new Set(mine)].join(', ') : 'aucun'}`);
    }
  }
  // Ancienne entrée chargée depuis ce même dossier : retirée (entrée et empreinte de Secure Preferences).
  let secureChanged = false;
  const samePath = (p) => { try { return !!p && realpathSync(p) === repo; } catch { return false; } };
  if (oldHere && samePath(entry(OLD).path)) {
    if (prefs.extensions?.settings?.[OLD]) { delete prefs.extensions.settings[OLD]; prefsChanged = true; }
    if (secure.extensions?.settings?.[OLD]) { delete secure.extensions.settings[OLD]; secureChanged = true; }
    if (secure.protection?.macs?.extensions?.settings?.[OLD]) { delete secure.protection.macs.extensions.settings[OLD]; secureChanged = true; }
    lines.push('ancienne Mia retirée (ses données restent sur le disque)');
    migrated++;
  }
  if (prefsChanged) { save(prefsFile, `${name}/Preferences`); if (!dry) writeFileSync(prefsFile, JSON.stringify(prefs)); }
  if (secureChanged) { save(secureFile, `${name}/Secure Preferences`); if (!dry) writeFileSync(secureFile, JSON.stringify(secure)); }
  if (lines.length) console.log(`- ${name} : ${lines.join(' ; ')}`);
}

// Hôte natif : nouvel identifiant autorisé (les autres gardés).
const hostFile = join(chrome, 'NativeMessagingHosts', 'com.mia.host.json');
if (existsSync(hostFile)) {
  const host = JSON.parse(readFileSync(hostFile, 'utf8'));
  const origin = `chrome-extension://${NEW}/`;
  if (!(host.allowed_origins || []).includes(origin)) {
    save(hostFile, 'NativeMessagingHosts/com.mia.host.json');
    host.allowed_origins = [...(host.allowed_origins || []), origin];
    if (!dry) writeFileSync(hostFile, `${JSON.stringify(host, null, 2)}\n`);
    console.log('- hôte natif : nouvel identifiant autorisé');
  }
}

if (!migrated) console.log(`Aucune donnée trouvée pour ${OLD} : vérifiez l'ancien identifiant (chrome://extensions) et passez-le avec --old.`);
else if (!dry) console.log(`\nTerminé. Sauvegarde : ${backup}\nRelancez Chrome et vérifiez Mia (chargez le dossier dans les profils où elle n'apparaît pas).`);
