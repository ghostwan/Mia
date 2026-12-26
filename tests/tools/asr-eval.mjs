#!/usr/bin/env node
// Compare des transcriptions d'une même réunion à une transcription de référence (corrigée à la main) :
//   node tests/tools/asr-eval.mjs reference.txt parakeet.txt whisper.txt [--lexicon lexique.txt]
// Chaque fichier est une transcription au format « Télécharger (.txt) » de l'enregistreur (heures « [mm:ss] » et « Nom : » ignorés).
// Rend, par transcription : le taux d'erreur de mots (WER), et pour chaque terme du lexique, combien de ses occurrences de la
// référence sont retrouvées — brutes, puis après application du lexique. Le fichier de lexique a le format des réglages
// (« ZHA = ZH, the hache », un terme par ligne) ; sans lui, seul le WER est calculé.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseLexicon, applyLexicon } from '../../lib/lexicon.js';

const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Texte d'une transcription → mots comparables (sans heure, sans nom d'intervenant, sans ponctuation ni accents). */
export function tokens(text) {
  return fold(String(text).split(/\r?\n/).map((l) => l.replace(/^\s*\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/, '').replace(/^\s*[\p{L}][\p{L}' .-]{0,30} : /u, '')).join(' '))
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** Taux d'erreur de mots : (substitutions + insertions + suppressions) / mots de la référence. */
export function wer(reference, hypothesis) {
  const r = tokens(reference), h = tokens(hypothesis);
  if (!r.length) return h.length ? 1 : 0;
  let prev = Array.from({ length: h.length + 1 }, (_, j) => j);
  for (let i = 1; i <= r.length; i++) {
    const cur = [i];
    for (let j = 1; j <= h.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[h.length] / r.length;
}

/** Part des occurrences du terme dans la référence que la transcription contient aussi (null si le terme n'y est pas). */
export function termRecall(reference, hypothesis, term) {
  const count = (text) => {
    const t = tokens(term).join(' ');
    return t ? (` ${tokens(text).join(' ')} `.split(` ${t} `).length - 1) : 0;
  };
  const expected = count(reference);
  return expected ? Math.min(count(hypothesis), expected) / expected : null;
}

export function evaluate(reference, hypothesis, lexicon) {
  const terms = (lexicon?.entries || []).map((e) => e.term);
  const fixed = lexicon ? applyLexicon(hypothesis, lexicon) : hypothesis;
  return {
    wer: wer(reference, hypothesis), werLexicon: lexicon ? wer(reference, fixed) : null,
    terms: terms.map((term) => ({ term, raw: termRecall(reference, hypothesis, term), lexicon: termRecall(reference, fixed, term) })).filter((t) => t.raw !== null),
  };
}

const pct = (x) => (x === null ? '  –  ' : `${(x * 100).toFixed(1).padStart(5)}%`);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const li = args.indexOf('--lexicon');
  const lexFile = li >= 0 ? args.splice(li, 2)[1] : null;
  const [refFile, ...hypFiles] = args;
  if (!refFile || !hypFiles.length) { console.error('Usage : asr-eval.mjs reference.txt transcription.txt [autre.txt …] [--lexicon lexique.txt]'); process.exit(2); }
  const lexicon = lexFile ? { enabled: true, entries: parseLexicon(fs.readFileSync(lexFile, 'utf8')) } : null;
  const reference = fs.readFileSync(refFile, 'utf8');
  console.log(`Référence : ${tokens(reference).length} mots\n`);
  for (const file of hypFiles) {
    const r = evaluate(reference, fs.readFileSync(file, 'utf8'), lexicon);
    console.log(`${file}\n  WER ${pct(r.wer)}${lexicon ? `   avec lexique ${pct(r.werLexicon)}` : ''}`);
    if (r.terms.length) console.log(`  ${'terme'.padEnd(24)} brut     avec lexique\n${r.terms.map((t) => `  ${t.term.padEnd(24)} ${pct(t.raw)}  ${pct(t.lexicon)}`).join('\n')}`);
    console.log();
  }
}
