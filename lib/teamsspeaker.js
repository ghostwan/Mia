// « Qui parle » d'après l'onglet Teams (expérimental, experimental.teamsSpeaker) : pendant un enregistrement, la page
// d'enregistrement interroge l'onglet de la réunion Teams web quelques fois par seconde. Le nom donné par Teams
// désigne la personne qui parle (comme un clic sur son bouton) ; quand Teams ne tranche pas (personne, plusieurs
// voix, onglet introuvable), la reconnaissance des voix décide. Rien ne sort de l'ordinateur : seul le nom affiché
// par Teams est lu, dans la page déjà ouverte.
//
// Teams ne documente pas sa page : trois indices, du plus sûr au plus fragile.
//   1. Sous-titres en direct (s'ils sont activés) : l'auteur de la dernière ligne dont le texte avance.
//   2. Éléments dont l'aria-label ou le title dit que la personne parle (« Alice Dupont, en train de parler »).
//   3. Contour « niveau de voix » visible autour d'une vignette (data-tid="voice-level-stream-outline").
import { sameName, findPerson, firstNames } from './people.js';

export const TEAMS_URLS = ['https://teams.microsoft.com/*', 'https://teams.live.com/*', 'https://teams.cloud.microsoft/*'];

/**
 * Injectée dans chaque cadre de l'onglet Teams (chrome.scripting, allFrames) : autonome, sans import.
 * Renvoie { call, speakers, via } : réunion en cours dans ce cadre, noms de ceux qui parlent, indice utilisé.
 */
export function teamsSpeakingProbe() {
  const st = (window.__miaSpk ||= { cap: null, capAt: 0, capWho: '' });
  const now = Date.now();
  const txt = (e) => (e?.textContent || '').replace(/\s+/g, ' ').trim();
  const shown = (e) => !!e && e.getClientRects().length > 0;
  const call = !!document.querySelector('[data-tid="hangup-main-btn"], [data-tid="call-hangup"], #hangup-button, [data-tid="call-composite"], [data-tid="closed-caption-text"]')
    || [...document.querySelectorAll('button[aria-label], button[title]')].some((b) => /^(quitter|raccrocher|leave|hang up)\b/i.test(b.getAttribute('aria-label') || b.title || ''));

  // 1. Sous-titres : la dernière ligne, si son texte a bougé depuis moins de 1,5 s.
  const lines = document.querySelectorAll('[data-tid="closed-caption-text"]');
  const last = lines[lines.length - 1];
  if (last) {
    let author = null;
    for (let p = last.parentElement, i = 0; p && i < 6 && !author; p = p.parentElement, i++) author = p.querySelector('[data-tid="author"]');
    const key = `${lines.length}|${txt(last).length}|${txt(author)}`;
    if (key !== st.cap) { st.cap = key; st.capAt = now; st.capWho = txt(author); }
  }
  if (st.capWho && now - st.capAt < 1500) return { call: true, speakers: [st.capWho], via: 'captions' };

  // 2. Libellés d'accessibilité qui disent qu'une personne parle.
  const SPEAK = /\b(en train de parler|parle|speaking|is talking)\b/i;
  const named = new Set();
  for (const e of document.querySelectorAll('[aria-label], [title]')) {
    const label = e.getAttribute('aria-label') || e.title || '';
    if (label.length > 160 || !SPEAK.test(label) || /ne parle pas|not speaking|muet|muted/i.test(label) || !shown(e)) continue;
    const name = label.split(/[,،·|]| - | – /)[0].replace(SPEAK, '').trim();
    if (name && name.length < 80) named.add(name);
  }
  if (named.size) return { call: true, speakers: [...named], via: 'labels' };

  // 3. Contour de niveau de voix visible autour d'une vignette.
  const outlined = new Set();
  for (const o of document.querySelectorAll('[data-tid="voice-level-stream-outline"]')) {
    if (!shown(o)) continue;
    const css = getComputedStyle(o);
    const visible = css.visibility !== 'hidden' && Number(css.opacity) > 0.3
      && ((parseFloat(css.borderTopWidth) > 0 && css.borderTopStyle !== 'none' && !/rgba\(.*,\s*0\)|transparent/.test(css.borderTopColor)) || (css.boxShadow && css.boxShadow !== 'none'));
    if (!visible) continue;
    const tile = o.closest('[data-cid="calling-participant-stream"], [data-tid*="participant"], [role="group"], [role="listitem"]') || o.parentElement;
    const name = tile?.getAttribute('aria-label')?.split(',')[0]?.trim() || txt(tile?.querySelector('[data-tid="participant-name"], [data-tid*="display-name"]'));
    if (name && name.length < 80) outlined.add(name);
  }
  if (outlined.size) return { call: true, speakers: [...outlined], via: 'outline' };
  return { call, speakers: [], via: '' };
}

/** Résultats de tous les cadres réunis : un seul nom (sous-titres d'abord), plusieurs, ou aucun. */
export function mergeProbes(results = []) {
  const ok = results.map((r) => r?.result).filter(Boolean);
  const call = ok.some((r) => r.call);
  const caption = ok.find((r) => r.via === 'captions');
  if (caption) return { call, speakers: caption.speakers, via: 'captions' };
  const speakers = [...new Set(ok.flatMap((r) => r.speakers || []))];
  return { call, speakers, via: ok.find((r) => r.speakers?.length)?.via || '' };
}

const ME = /^(vous|moi|you|me)$/i;
/** Nom Teams nettoyé : sans « (Invité) », « (Externe) »…, et « Dupont, Alice » remis à l'endroit. */
export function cleanTeamsName(raw) {
  let s = String(raw || '').replace(/\s*[([][^)\]]*[)\]]\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const comma = s.match(/^([^,]+),\s*([^,]+)$/);
  if (comma) s = `${comma[2]} ${comma[1]}`;
  return s;
}

/**
 * Nom à afficher pour une personne vue dans Teams : vous-même (« Vous », « You » ou votre nom), un participant déjà
 * listé (même nom, même nom complet dans l'annuaire, ou même prénom sans ambiguïté), sinon un nouveau nom (réduit au
 * prénom si le réglage le demande). { name, known } ; name vide si rien d'exploitable.
 */
export function resolveTeamsName(raw, { people = [], userName = '', dir = [], shorten = true, voiceNames = [] } = {}) {
  const full = cleanTeamsName(raw);
  if (!full) return { name: '', known: false };
  if (ME.test(full) || (userName && sameName(full, userName))) return { name: userName || full, known: true };
  const same = people.find((p) => sameName(p, full)) || people.find((p) => { const f = findPerson(p, dir)?.full; return f && sameName(f, full); });
  if (same) return { name: same, known: true };
  const nick = findPerson(full, dir)?.nick;
  if (nick) return { name: nick, known: people.some((p) => sameName(p, nick)) };
  const first = full.split(/\s+/)[0];
  const byFirst = people.filter((p) => !p.includes(' ') && sameName(p, first));
  if (byFirst.length === 1) return { name: byFirst[0], known: true };
  if (userName && !userName.includes(' ') && sameName(userName, first) && !people.some((p) => p !== userName && sameName(p.split(/\s+/)[0], first))) return { name: userName, known: true };
  return { name: shorten ? firstNames([full], voiceNames)[0] : full, known: false };
}

/**
 * Suit l'onglet Teams pendant un enregistrement. onSpeaker(nom brut | '') est appelé quand la personne qui parle
 * change (stable sur deux relevés) ; onState({ tab, call, via, speakers }) à chaque relevé, pour l'affichage.
 */
export function watchTeams({ onSpeaker, onState, every = 400 }) {
  let tabId = null, lastFind = 0, stopped = false, candidate = '', seen = 0, current = '', silentSince = 0;
  const find = async () => {
    const tabs = await chrome.tabs.query({ url: TEAMS_URLS }).catch(() => []);
    // Plusieurs onglets Teams : celui qui fait du son (la réunion), sinon le plus récent.
    const pick = tabs.find((t) => t.audible) || tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
    tabId = pick?.id ?? null;
  };
  const tick = async () => {
    if (stopped) return;
    try {
      if (tabId === null || Date.now() - lastFind > 5000) { lastFind = Date.now(); await find(); }
      let state = { call: false, speakers: [], via: '' };
      if (tabId !== null) {
        const res = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: teamsSpeakingProbe }).catch(() => { tabId = null; return []; });
        state = mergeProbes(res);
      }
      onState?.({ tab: tabId !== null, ...state });
      // Une seule personne : candidate, retenue au deuxième relevé identique. Personne ou plusieurs : rendu à la voix
      // après 2 s (un silence entre deux phrases ne doit pas effacer la personne qui parle).
      const one = state.speakers.length === 1 ? state.speakers[0] : '';
      if (one) {
        silentSince = 0;
        seen = one === candidate ? seen + 1 : 1;
        candidate = one;
        if (seen >= 2 && one !== current) { current = one; onSpeaker(one); }
      } else {
        candidate = ''; seen = 0;
        if (!silentSince) silentSince = Date.now();
        if (current && (state.speakers.length > 1 || Date.now() - silentSince > 2000)) { current = ''; onSpeaker(''); }
      }
    } catch { /* onglet fermé ou rechargé : on réessaie */ }
    if (!stopped) setTimeout(tick, every);
  };
  tick();
  return { stop: () => { stopped = true; } };
}
