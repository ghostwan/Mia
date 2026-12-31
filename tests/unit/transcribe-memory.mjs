// Mémoire du moteur de transcription (native/mia-transcribe.py), avec des paquets Python factices : options demandées à
// onnxruntime, version complète jamais chargée à la place de Parakeet, refus clair quand la mémoire manque.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../native/mia-transcribe.py');
const dir = mkdtempSync(path.join(tmpdir(), 'mia-asr-'));
try {
  const libs = path.join(dir, 'libs'); mkdirSync(libs);
  const calls = path.join(dir, 'calls.txt');
  writeFileSync(path.join(libs, 'numpy.py'), '');
  writeFileSync(path.join(libs, 'onnxruntime.py'), 'class SessionOptions:\n    enable_cpu_mem_arena = True\n');
  writeFileSync(path.join(libs, 'onnx_asr.py'), `import json
def load_model(model, quantization=None, sess_options=None):
    try: score = open("/proc/self/oom_score_adj").read().strip()
    except OSError: score = ""
    with open(${JSON.stringify(calls)}, "a") as f: f.write(json.dumps([quantization, sess_options.enable_cpu_mem_arena, score]) + "\\n")
    raise OSError("reseau coupe")
`);
  const run = (model, freeKb) => {
    rmSync(calls, { force: true });
    const info = path.join(dir, 'meminfo'); writeFileSync(info, `MemTotal: 8000000 kB\nMemAvailable: ${freeKb} kB\nSwapFree: 0 kB\nHugePages_Total: 0\n`);
    const r = spawnSync('python3', [script, model], { encoding: 'utf8', env: { ...process.env, PYTHONPATH: libs, MIA_MEMINFO: info, PYTHONDONTWRITEBYTECODE: '1' } });
    let made = []; try { made = readFileSync(calls, 'utf8').trim().split('\n').map(JSON.parse); } catch { /* aucun chargement */ }
    return { made, fatal: r.stdout.trim().split('\n').map((l) => JSON.parse(l).fatal).filter(Boolean)[0] };
  };
  // Sans réseau puis avec : deux essais, tous en version légère.
  const parakeet = run('nemo-parakeet-tdt-0.6b-v3', 4000000);
  assert.deepEqual(parakeet.made.map(([q, arena]) => [q, arena]), [['int8', false], ['int8', false]], 'Parakeet : version légère seulement, sans réserve de mémoire');
  if (process.platform === 'linux') assert.equal(parakeet.made[0][2], '1000', 'sacrifié avant les pages de Mia');
  assert.match(parakeet.fatal, /Impossible de charger/);
  assert.deepEqual(run('autre-modele', 4000000).made.map(([q]) => q), ['int8', null, 'int8', null], 'autre modèle : version complète si la légère n’existe pas');
  const tight = run('nemo-parakeet-tdt-0.6b-v3', 700000);
  assert.deepEqual([tight.made.length, /Pas assez de mémoire libre.*683 Mo/.test(tight.fatal)], [0, true], tight.fatal);
  assert.equal(run('whisper-base', 700000).made.length > 0, true, 'petit modèle : pas de refus');
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log('mémoire de la transcription : ok');
