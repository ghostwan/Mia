// Rappels à heure dite (module Liste de tâches) : un rappel est un court événement dans l'agenda de l'utilisateur,
// qui sonne aussi sur son téléphone. Avec un connecteur d'agenda (mode CLI), le modèle crée l'événement lui-même,
// après validation ; sinon Mia ouvre le formulaire de l'agenda, déjà rempli, que l'utilisateur enregistre.
// Rien n'est stocké par Mia : le rappel vit dans l'agenda.
import { cliConnector, serviceOn } from './storage.js';

export const CALENDARS = { google: 'Google Agenda', outlook: 'Outlook' };
const DEFAULT_MINUTES = 15;

/**
 * Agenda de l'utilisateur, d'après ce qui est déjà réglé : la source d'agenda choisie, sinon le service ou le
 * connecteur branché ; '' si rien ne le dit (le modèle demande alors lequel).
 */
export function reminderCalendar(settings) {
  const source = settings?.dashboard?.source;
  if (source === 'google') return 'google';
  const ms = serviceOn(settings, 'm365'); // Outlook et Teams utilisés
  if (ms && ['m365', 'workiq', 'outlook'].includes(source)) return 'outlook';
  if ((ms && settings.services.m365.session !== false) || (Array.isArray(settings?.mcpSeen) && cliConnector(settings, 'workiq'))) return 'outlook';
  if (Array.isArray(settings?.mcpSeen) && cliConnector(settings, 'google')) return 'google';
  return '';
}

const pad = (n) => String(n).padStart(2, '0');

/** « AAAA-MM-JJTHH:MM » (heure locale de l'utilisateur) → Date, ou null si la date n'existe pas. */
export function parseStart(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2})?$/.exec(String(value || '').trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const date = new Date(y, mo - 1, d, h, mi);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d && date.getHours() === h && date.getMinutes() === mi ? date : null;
}

/** Durée du rappel dans l'agenda : 15 minutes par défaut, 5 minutes à 8 heures. */
export const reminderMinutes = (value) => Math.min(480, Math.max(5, Math.round(Number(value)) || DEFAULT_MINUTES));

/**
 * Adresse du formulaire de création d'événement, déjà rempli (objet, horaire, note). Les heures sont données sans
 * fuseau : l'agenda les lit dans celui de l'utilisateur.
 */
export function reminderUrl({ calendar, title, start, minutes, details = '' }) {
  const end = new Date(start.getTime() + reminderMinutes(minutes) * 60000);
  if (calendar === 'google') {
    const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
    const q = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${stamp(start)}/${stamp(end)}` });
    if (details) q.set('details', details);
    return `https://calendar.google.com/calendar/render?${q}`;
  }
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
  const q = new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent', subject: title, startdt: iso(start), enddt: iso(end) });
  if (details) q.set('body', details);
  return `https://outlook.office.com/calendar/deeplink/compose?${q}`;
}

/** « vendredi 25 décembre à 14:00 » */
export const reminderWhen = (start) => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(start);
