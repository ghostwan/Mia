// Mes réunions : ce que partagent le fil, la vue jour par jour et la fiche d'une réunion.
import { dayKey, meetingPageUrl } from '../lib/dashboard.js';
import { convFirst, openContext, eventContext } from '../lib/convcontext.js';

export const $ = (id) => document.getElementById(id);
export const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.filter((c) => c != null && c !== '')); return n; };
export const hm = (t) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(t);
export const DAY = 86400000;
export const midnight = (t) => new Date(t).setHours(0, 0, 0, 0);
export const longDay = (t) => new Date(t).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
export const isToday = (t) => new Date(t).toDateString() === new Date().toDateString();
export const dayTitle = (t) => (isToday(t) ? "Aujourd'hui" : longDay(t).replace(/^./, (c) => c.toUpperCase()));
/** Adresse de la vue jour par jour, sur le jour `t`. */
export const dayUrl = (t) => `meetings.html?view=day${isToday(t) ? '' : `&day=${dayKey(t)}`}`;

/** Indicateur d'attente animé, avec les secondes écoulées (la lecture par un modèle prend parfois une minute). */
export function loading(text) {
  const t0 = Date.now();
  const secs = el('span', { className: 'secs' });
  const timer = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); secs.textContent = s >= 3 ? `${s} s` : ''; }, 1000);
  const label = el('span', { textContent: text });
  return { box: el('div', { className: 'loading', role: 'status' }, el('span', { className: 'spinner' }), label, secs), stop: () => clearInterval(timer), say: (t) => { label.textContent = t; } };
}

/** Fiche d'une réunion de l'agenda. */
export const sheetUrl = (event) => meetingPageUrl(event.id, isToday(event.start) ? '' : dayKey(event.start));
/**
 * Clic sur une réunion de l'agenda. C'est la seule différence entre Mia normale et « Tout en conversation » : la première
 * ouvre la fiche de la réunion, la seconde sa conversation, nourrie de son contexte.
 */
export const openEvent = (settings, event) => (convFirst(settings, 'meetings') ? openContext(eventContext(event)) : location.assign(sheetUrl(event)));
