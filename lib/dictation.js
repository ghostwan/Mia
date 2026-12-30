// Découpage du son dicté, sans micro ni moteur (testable seul). Un modèle de transcription a besoin de contexte : un
// bout de phrase isolé change de langue ou devient un autre mot. Un passage grandit donc d'une pause à l'autre et se
// retranscrit en entier ; le nouveau texte remplace le précédent, jusqu'à ce que le passage soit clos.
export const FRAME = 1600;     // trames de 100 ms à 16 kHz (record/pcm-worklet.js)
const LEAD = 4;                // amorce gardée avant la première parole : le début d'un mot est souvent faible
const PAUSE = 7;               // 0,7 s sans voix : le texte affiché se met à jour
const KEEP_SILENCE = 10;       // au-delà d'une seconde, une hésitation n'est plus gardée dans le son transcrit
const CLOSE_AFTER = 150;       // 15 s : la prochaine pause clôt le passage
const BREATH_AFTER = 220;      // 22 s : une respiration (0,3 s) suffit
const MAX = 280;               // 28 s : Whisper ne lit pas plus de 30 s
const WINDOW = 50;             // le bruit de fond se mesure sur les 5 dernières secondes
const QUIET = 0.0008;          // pièce calme, supposée tant que rien n'est mesuré : on parle souvent dès le clic
const MIN_VOICED = 2;          // un claquement de touche n'est pas une parole

const level = (frame) => { let sum = 0; for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i]; return Math.sqrt(sum / frame.length); };
const newPassage = (frames = [], levels = []) => ({ frames, levels, voiced: 0, last: 0 });

export function createSplitter() {
  const recent = Array(10).fill(QUIET);
  let silence = 0;
  let p = newPassage();
  // Bruit de fond : le niveau des creux récents. Mêmes seuils que l'enregistreur de réunions : une voix basse passe.
  const threshold = () => Math.min(0.02, Math.max(0.0025, 3 * [...recent].sort((a, b) => a - b)[Math.floor(recent.length / 10)]));
  const close = (rest = newPassage()) => { const closed = p; p = rest; silence = 0; return { closed }; };
  return {
    /** Passage en cours : `frames`, et `last` = nombre de trames jusqu'à la dernière parole. */
    get passage() { return p; },
    /** Ajoute une trame ; renvoie { level }, avec `pause: true` (texte à rafraîchir) ou `closed` (passage terminé). */
    push(frame) {
      const rms = level(frame);
      recent.push(rms);
      if (recent.length > WINDOW) recent.shift();
      const voiced = rms > threshold();
      silence = voiced ? 0 : silence + 1;
      if (voiced) p.voiced++;
      if (!voiced && p.voiced && silence > KEEP_SILENCE) return { level: rms };
      p.frames.push(frame); p.levels.push(rms);
      if (voiced) p.last = p.frames.length;
      if (!p.voiced) { if (p.frames.length > LEAD) { p.frames.shift(); p.levels.shift(); } return { level: rms }; }
      if (silence === PAUSE && p.voiced < MIN_VOICED) { p = newPassage(); return { level: rms }; }
      const n = p.frames.length;
      if (n >= MAX) {
        // Parole sans pause : couper au plus faible des trois dernières secondes, pas au milieu d'un mot.
        let cut = n - 30;
        for (let i = cut; i < n; i++) if (p.levels[i] < p.levels[cut]) cut = i;
        const rest = newPassage(p.frames.splice(cut), p.levels.splice(cut));
        rest.levels.forEach((l, i) => { if (l > threshold()) { rest.voiced++; rest.last = i + 1; } });
        p.last = Math.min(p.last, cut);
        return { level: rms, ...close(rest) };
      }
      if ((silence === PAUSE && n >= CLOSE_AFTER) || (silence === 3 && n >= BREATH_AFTER)) return { level: rms, ...close() };
      return silence === PAUSE ? { level: rms, pause: true } : { level: rms };
    },
    /** Fin de la dictée : le dernier passage, ou null s'il n'y a rien à transcrire. */
    end() { return p.voiced >= MIN_VOICED ? close().closed : null; },
  };
}

/** Trames mises bout à bout (à partir de `from`, jusqu'à `to`). */
export function joinFrames(frames, from = 0, to = frames.length) {
  const out = new Float32Array((to - from) * FRAME);
  for (let i = from; i < to; i++) out.set(frames[i], (i - from) * FRAME);
  return out;
}

/**
 * Remplace dans `value` le texte provisoire `live` { start, text } par `text`. Renvoie { value, live, caret }, ou null si
 * le texte provisoire n'est plus là tel quel (l'utilisateur l'a corrigé ou envoyé) : il ne faut alors pas y toucher.
 */
export function placeDictation(value, live, text, caret = value.length) {
  const old = live?.text || '';
  let start = old ? live.start : caret;
  if (old && value.slice(start, start + old.length) !== old) {
    start = value.indexOf(old);
    if (start < 0 || value.indexOf(old, start + 1) >= 0) return null;
  }
  const before = value.slice(0, start);
  const piece = (text && before && !/\s$/.test(before) ? ' ' : '') + text;
  const end = start + old.length;
  const moved = caret <= start ? caret : caret >= end ? caret + piece.length - old.length : start + piece.length;
  return { value: before + piece + value.slice(end), live: { start, text: piece }, caret: old ? moved : start + piece.length };
}
