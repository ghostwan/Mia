// Vérification sous Windows (workflow « Windows ») après release\installer\windows\install-tools.ps1 :
// enregistrement de l'hôte natif dans le registre, lancement par le .bat comme le fait Chrome, et lancement
// de la CLI par ses trois formes (raccourci npm .cmd trouvé dans le PATH, .cmd quelconque, script .js).
import assert from 'node:assert';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') { console.log('Windows seulement : rien à vérifier ici.'); process.exit(0); }
const here = dirname(fileURLToPath(import.meta.url));
const RELEASE_ID = 'miaaejifbjokdhceagmhfddbdpnogpop';
const FAKE = join(here, '../fixtures/fake-copilot.mjs');

/** Échange de trames native messaging avec un hôte lancé ; résout au premier message qui satisfait `until`. */
function talk(command, args, messages, until, { shell = false, timeout = 60000, env = process.env } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(command, args, { shell, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let buf = Buffer.alloc(0); let err = ''; const seen = [];
    const timer = setTimeout(() => { p.kill(); reject(new Error(`délai dépassé ; reçu : ${JSON.stringify(seen)} ; stderr : ${err}`)); }, timeout);
    p.stderr.on('data', (d) => { err += d; });
    p.stdout.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
        const msg = JSON.parse(buf.subarray(4, 4 + buf.readUInt32LE(0)).toString());
        buf = buf.subarray(4 + buf.readUInt32LE(0));
        seen.push(msg);
        const next = until(msg, seen);
        if (next === true) { clearTimeout(timer); p.stdin.end(); setTimeout(() => p.kill(), 2000); resolve(seen); return; }
        if (next) send(next);
      }
    });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    const send = (m) => { const b = Buffer.from(JSON.stringify(m)); const h = Buffer.alloc(4); h.writeUInt32LE(b.length); p.stdin.write(Buffer.concat([h, b])); };
    messages.forEach(send);
  });
}
const initialize = { acp: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1, clientCapabilities: {} } } };
const acpAnswer = (m) => (m.ready ? initialize : m.acp?.id === 1 ? true : m.fatal ? (() => { throw new Error(m.fatal); })() : undefined);

// 1. Registre → manifeste → lanceur.
const reg = execFileSync('reg', ['query', 'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.mia.host', '/ve'], { encoding: 'utf8' });
const manifestPath = /REG_SZ\s+(.+)/.exec(reg)[1].trim();
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
assert.equal(manifest.name, 'com.mia.host');
assert.ok(manifest.allowed_origins.includes(`chrome-extension://${RELEASE_ID}/`), manifest.allowed_origins);
assert.ok(/\.bat$/i.test(manifest.path), manifest.path);
for (const k of ['Microsoft\\Edge', 'BraveSoftware\\Brave-Browser', 'Chromium']) execFileSync('reg', ['query', `HKCU\\Software\\${k}\\NativeMessagingHosts\\com.mia.host`, '/ve']);
console.log('registre et manifeste : ok', manifest.path);
console.log(readFileSync(manifest.path, 'latin1'));

// 2. Comme Chrome : cmd.exe lance le .bat avec l'origine en argument.
const launch = [`"${manifest.path}"`, `chrome-extension://${RELEASE_ID}/`, '--parent-window=0'];
let seen = await talk(launch[0], launch.slice(1), [{ listSessions: true }], (m) => ('localSessions' in m ? true : undefined), { shell: true });
assert.ok(Array.isArray(seen.at(-1).localSessions));
console.log('hôte lancé par le .bat : ok');

// 3. La vraie CLI Copilot installée par les outils démarre en ACP (initialize ne demande pas de connexion).
seen = await talk(launch[0], launch.slice(1), [{ start: {} }], acpAnswer, { shell: true, timeout: 120000 });
console.log('CLI Copilot réelle en ACP : ok', JSON.stringify(seen.at(-1).acp.result?.agentInfo || {}));

// 4. Formes de la CLI, avec le faux agent : raccourci npm trouvé dans le PATH, .cmd quelconque, script .js.
const dir = mkdtempSync(join(tmpdir(), 'mia-win-'));
mkdirSync(join(dir, 'node_modules', 'fake'), { recursive: true });
copyFileSync(FAKE, join(dir, 'node_modules', 'fake', 'cli.mjs'));
writeFileSync(join(dir, 'copilot.cmd'), '@ECHO off\r\nSET dp0=%~dp0\r\n"%_prog%"  "%dp0%\\node_modules\\fake\\cli.mjs" %*\r\n');
writeFileSync(join(dir, 'agent perso.cmd'), `@echo off\r\n"${process.execPath}" "${join(dir, 'node_modules', 'fake', 'cli.mjs')}" %*\r\n`);
const HOST = join(dirname(manifest.path), 'mia-host.mjs');
const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH');
const env = { ...process.env, [pathKey]: `${dir};${process.env[pathKey]}` };
for (const [label, copilot] of [['raccourci npm dans le PATH', 'copilot'], ['.cmd avec espace', join(dir, 'agent perso.cmd')], ['script .mjs', join(dir, 'node_modules', 'fake', 'cli.mjs')]]) {
  seen = await talk(process.execPath, [HOST, '--copilot', copilot], [{ start: { model: 'gpt-x' } }], acpAnswer, { env });
  assert.equal(seen.at(-1).acp.result.agentInfo.name, 'Copilot');
  console.log(`CLI par ${label} : ok`);
}
console.log('Windows : tout est ok');
process.exit(0);
