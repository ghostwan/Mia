// Dictée de Mia à distance : reconnaissance vocale du navigateur du téléphone. Le texte s'écrit pendant la parole et se
// corrige au fil des mots. Chargé par sidepanel/dictate.js et native/remote/chat.js (téléphone : aucun appel chrome.*).
const STOP_WAIT = 1000; // sur téléphone, le navigateur n'annonce pas toujours la fin de l'écoute

const words = (t) => t.trim().split(/\s+/).filter(Boolean);
const fold = (t) => t.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]+/gu, '');
/** `next` reprend-il `prev` depuis le début, en l'allongeant ou en le confirmant ? */
const extendsText = (next, prev) => { const a = words(prev).map(fold), b = words(next).map(fold); return a.length > 0 && a.every((w, i) => (i === a.length - 1 ? b[i]?.startsWith(w) : b[i] === w)); };

/** Texte de toute une écoute. Android redonne la phrase à chaque mot (« je », « je veux »…) comme autant de résultats : gardée une fois. */
export function speechText(results) {
  const out = [];
  for (const r of results) {
    const t = (r[0]?.transcript || '').trim();
    if (!t) continue;
    if (out.length && extendsText(t, out.at(-1))) out[out.length - 1] = t; else out.push(t);
  }
  return out.join(' ');
}

/** Code complet attendu par le navigateur : la variante du téléphone (fr-CA…), sinon la plus courante. */
export const speechLang = (code, languages = navigator.languages || []) => languages.find((l) => l.toLowerCase().startsWith(`${code}-`)) || { fr: 'fr-FR', en: 'en-US' }[code] || code;

/**
 * Lance l'écoute. `write(texte, provisoire)` écrit et renvoie de quoi remplacer ce texte (placeDictation), ou null s'il a
 * été changé entre-temps ; `onError(code)` ; `onEnd()` une seule fois. Renvoie { stop }. Lève une erreur si le micro ne démarre pas.
 */
export function listen(Speech, { lang, write, onError, onEnd }) {
  let current; let stopping = false; let over = false;
  const finish = () => { if (!over) { over = true; onEnd(); } };
  function start() {
    const s = new Speech();
    let heard = false; let live = null; let kept = 0; // kept : mots déjà écrits que l'utilisateur a repris à la main
    s.lang = lang; s.continuous = true; s.interimResults = true;
    s.onresult = (e) => {
      if (over || s !== current) return;
      const said = words(speechText(e.results));
      if (!said.length) return;
      heard = true;
      let text = said.slice(kept).join(' ');
      if (!text || text === live?.text.trim()) return;
      const next = write(text, live);
      if (next) { live = next; return; }
      // Texte corrigé ou envoyé pendant la dictée : il reste tel quel, seule la suite s'ajoute.
      kept += words(live.text).length; live = null;
      text = said.slice(kept).join(' ');
      if (text) live = write(text, null);
    };
    s.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') { stopping = true; onError(e.error); } };
    s.onend = () => {
      if (s !== current || over) return;
      // Android coupe l'écoute au premier silence : elle reprend, sauf si rien n'a été dit cette fois.
      if (stopping || !heard) { finish(); return; }
      try { start(); } catch { finish(); }
    };
    current = s;
    s.start();
  }
  start();
  return { stop() { stopping = true; try { current.stop(); } catch { /* déjà arrêtée */ } setTimeout(finish, STOP_WAIT); } };
}
