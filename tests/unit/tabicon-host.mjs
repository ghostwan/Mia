// Hôte natif : icône d'onglet écrite dans icons/onglets/ du dossier de Mia (sites qui interdisent les images intégrées).
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, utimesSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tabIconUrl } from '../../lib/tabmarks.js';

const ok = (label, cond) => { console.log(label, cond); if (!cond) { console.error('ECHEC', label); process.exitCode = 1; } };
const HOST = fileURLToPath(new URL('../../native/mia-host.mjs', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'mia-tabicon-'));
const call = (req) => new Promise((resolve, reject) => {
  const p = spawn(process.execPath, [HOST], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, HOME: dir, USERPROFILE: dir } });
  let buf = Buffer.alloc(0);
  p.stdout.on('data', (d) => { buf = Buffer.concat([buf, d]); if (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) { p.stdin.end(); resolve(JSON.parse(buf.subarray(4, 4 + buf.readUInt32LE(0))).tabIconResult); } });
  p.on('error', reject);
  const body = Buffer.from(JSON.stringify({ tabIcon: req })), head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  p.stdin.write(Buffer.concat([head, body]));
});
const url = tabIconUrl('<path d="M3 3h9v9z" fill="currentColor" stroke="none"/>', 'vert');
const svg = decodeURIComponent(url.slice(url.indexOf(',') + 1));

ok('dossier qui n\'est pas Mia : refusé', (await call({ dir, svg })).ok === false && !existsSync(join(dir, 'icons')));
mkdirSync(join(dir, 'lib')); writeFileSync(join(dir, 'lib', 'storage.js'), ''); writeFileSync(join(dir, 'manifest.json'), '{"short_name":"Mia"}');
const icons = join(dir, 'icons', 'onglets');
const r = await call({ dir, svg });
ok('écrite, nommée par son empreinte', r.ok && r.name === `${createHash('sha256').update(svg).digest('hex')}.svg` && readFileSync(join(icons, r.name), 'utf8') === svg);
const bad = [svg.replace('<rect', '<script>x</script><rect'), svg.replace('<rect', '<rect onload="x"'), svg.replace('<rect', '<foreignObject/><rect'), svg.replace('<rect', '<image href="https://x.test"/><rect'), svg.replace('<rect', '<g/onload=x /><rect'), svg.replace('<svg ', '<svg onload="x" '), 'texte', svg + '<!-- -->', svg.replace('</svg>', `${' '.repeat(20000)}</svg>`)];
ok('contenu actif, étranger ou trop long : refusé', (await Promise.all(bad.map((s) => call({ dir, svg: s })))).every((x) => x.ok === false) && readdirSync(icons).length === 1);
for (let i = 0; i < 305; i++) { const f = join(icons, `${String(i).padStart(64, '0')}.svg`); writeFileSync(f, ''); utimesSync(f, i + 1, i + 1); }
writeFileSync(join(icons, 'autre.txt'), '');
await call({ dir, svg });
const left = readdirSync(icons);
ok('300 icônes au plus, les plus récentes ; autres fichiers intacts', left.filter((f) => f.endsWith('.svg')).length === 300 && left.includes(r.name) && left.includes('autre.txt') && !left.includes(`${'0'.repeat(64)}.svg`));
