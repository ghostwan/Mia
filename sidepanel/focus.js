// Bandeau du minuteur de focus (lib/focus.js), en haut du chat dans toutes les conversations : compteur, pause, arrêt, puis
// formulaire de clôture. « Saisir dans Tempo » écrit exactement ce que le formulaire montre ; sans Tempo, « Terminer » garde la durée.
import { icon } from './icons.js';
import { getFocus, openFocus, focusMs, focusMinutes, focusName, focusDay, pauseFocus, resumeFocus, reviewFocus, endFocus, deleteFocus, parseDuration, durationText, clock, ISSUE } from '../lib/focus.js';

const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.filter(Boolean)); return n; };
const LONG = 10 * 3600000; // au-delà, sans doute un minuteur oublié

/** `box` : le bandeau ; `settings()` : réglages ; `log({ date, minutes, issue, comment })` : saisie Tempo ; `tempo()` : service activé. */
export function mountFocus(box, { settings, tempo, log }) {
  let shown = ''; let timer = 0; let busy = false;
  const button = (name, title, run) => { const b = el('button', { type: 'button', className: 'icon', title, ariaLabel: title }, icon(name)); b.addEventListener('click', run); return b; };
  const name = (f) => (f.url ? el('a', { className: 't', href: f.url, target: '_blank', rel: 'noopener noreferrer', textContent: focusName(f), title: focusName(f) }) : el('span', { className: 't', textContent: focusName(f), title: focusName(f) }));

  function running(f) {
    const time = el('span', { className: 'focus-time', role: 'timer' });
    const tick = () => { time.textContent = clock(focusMs(f)); };
    tick();
    if (f.since) timer = setInterval(tick, 1000);
    return [el('div', { className: `pin-row focus-row${f.since ? '' : ' paused'}` }, icon('timer'), name(f), time, !f.since && el('span', { className: 'pin-state', textContent: 'en pause' }),
      f.since ? button('pause', 'Mettre en pause', () => pauseFocus(f.id)) : button('play', 'Reprendre', () => resumeFocus(f.id)),
      button('stop', 'Arrêter et noter la durée', () => reviewFocus(f.id)))];
  }

  function closing(f) {
    const viaTempo = tempo();
    const minutes = focusMinutes(f);
    const field = (label, { wide = false, ...props }) => { const input = el('input', { type: 'text', autocomplete: 'off', spellcheck: false, ...props }); return [el('label', { className: wide ? 'wide' : '' }, el('span', { textContent: label }), input), input]; };
    const [durationBox, duration] = field('Durée', { value: durationText(minutes) });
    const [issueBox, issue] = field('Ticket', { value: f.issue || (viaTempo && settings().services.tempo.defaultIssue) || '', placeholder: 'PROJ-123' });
    const [commentBox, comment] = field('Commentaire', { value: (viaTempo && settings().services.tempo.comment) || '', wide: true });
    const note = el('div', { className: 'focus-note', role: 'status', textContent: focusMs(f) > LONG ? 'Minuteur resté en marche longtemps : vérifiez la durée.' : '' });
    const bad = (input, text) => { note.textContent = text; note.classList.add('bad'); input.focus(); };
    const day = new Date(`${focusDay(f)}T12:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
    const done = async (write) => {
      if (busy) return;
      const min = parseDuration(duration.value);
      const key = issue.value.trim().toUpperCase();
      if (!min) return bad(duration, 'Durée à écrire comme « 1 h 25 » ou « 45 min ».');
      if ((write || key) && !ISSUE.test(key)) return bad(issue, 'Clé de ticket attendue, comme PROJ-123.');
      busy = true;
      for (const b of box.querySelectorAll('button, input')) b.disabled = true;
      note.classList.remove('bad'); note.textContent = write ? 'Saisie dans Tempo…' : '';
      let problem = '';
      try {
        // Un seul panneau à la fois, et une session encore ouverte : deux fenêtres ne saisissent pas deux fois.
        const got = await navigator.locks.request('mia-focus', { ifAvailable: true }, async (lock) => {
          if (!lock || (await getFocus()).find((x) => x.id === f.id)?.endedAt !== null) return false;
          if (write) await log({ date: focusDay(f), minutes: min, issue: key, comment: comment.value.trim() });
          await endFocus(f.id, { minutes: min, issue: key, logged: write });
          return true;
        });
        if (!got) problem = 'Cette session vient d’être close ailleurs.';
      } catch (e) { problem = e.message || String(e); }
      busy = false;
      if (problem) { for (const b of box.querySelectorAll('button, input')) b.disabled = false; bad(duration, problem); } else paint();
    };
    const main = el('button', { type: 'button', className: 'w-main', textContent: viaTempo ? 'Saisir dans Tempo' : 'Terminer', title: viaTempo ? `Saisir ce temps le ${day}` : 'Garder cette durée' });
    main.addEventListener('click', () => done(viaTempo));
    const skip = viaTempo && el('button', { type: 'button', className: 'pin-text', textContent: 'Terminer sans saisir' });
    skip && skip.addEventListener('click', () => done(false));
    const form = el('div', { className: 'focus-form' }, durationBox, issueBox, viaTempo && commentBox, note, el('div', { className: 'focus-actions' }, skip, main));
    form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); main.focus(); } }); // Entrée mène au bouton, sans écrire
    return [el('div', { className: 'pin-row focus-row paused' }, icon('timer'), name(f), el('span', { className: 'pin-state', textContent: day }),
      button('play', 'Reprendre', () => resumeFocus(f.id)), button('trash', 'Supprimer cette session', () => deleteFocus(f.id))), form];
  }

  async function paint() {
    if (busy) return; // la saisie en cours redessine à la fin
    const f = settings()?.experimental?.focusTimer ? openFocus(await getFocus()) : null;
    // Rien de changé : le formulaire en cours de saisie n'est pas redessiné.
    const key = f ? JSON.stringify([f, f.review && tempo()]) : '';
    if (key === shown) return;
    shown = key;
    clearInterval(timer);
    box.hidden = !f;
    box.replaceChildren(...(f ? (f.review ? closing(f) : running(f)) : []));
  }
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.focus) paint(); });
  return paint;
}
