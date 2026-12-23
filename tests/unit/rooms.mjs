// Salles de réunion : libellés d'Outlook (français, anglais), réunions sans salle, disponibilités, choix d'une salle par série.
import { parseEventLabel, missingRooms, roomPrefix, parseRooms, assignRooms, composeUrl, formShows, findingsText } from '../../lib/rooms.js';
import { DEFAULT_SETTINGS } from '../../lib/storage.js';
import { createRequire } from 'node:module';
const { verify, same } = createRequire(import.meta.url)('../lib.js');
const at = (...a) => new Date(...a).getTime();

verify('désactivé par défaut', DEFAULT_SETTINGS.experimental.rooms === false, '| salles habituelles vides', DEFAULT_SETTINGS.rooms.sites === '');

const fr = parseEventLabel('Daily, équipe Orion, 09:30 à 09:45, mardi 12 janvier 2027, Réunion Microsoft Teams; PAR-Room-3.12, Par Zoé Martin, Occupé, Événement récurrent');
same('libellé français', [fr.subject, fr.start, fr.end, fr.place, fr.organizer, fr.recurring], ['Daily, équipe Orion', at(2027, 0, 12, 9, 30), at(2027, 0, 12, 9, 45), 'Réunion Microsoft Teams; PAR-Room-3.12', 'Zoé Martin', true]);
const en = parseEventLabel('Sprint review, 1:30 PM to 2:30 PM, Monday, January 11, 2027, By Paul Durand, Busy');
same('libellé anglais', [en.subject, en.start, en.end, en.place, en.recurring], ['Sprint review', at(2027, 0, 11, 13, 30), at(2027, 0, 11, 14, 30), '', false]);
same('février, août, 1er', ['Point, 10:00 à 11:00, lundi 1er février 2027', 'Point, 10:00 à 11:00, lundi 2 août 2027'].map((l) => parseEventLabel(l).start), [at(2027, 1, 1, 10), at(2027, 7, 2, 10)]);
same('sans organisateur : les états ne sont pas un lieu', parseEventLabel('Point, 10:00 à 11:00, lundi 11 janvier 2027, Salle Ada, Occupé, Événement récurrent').place, 'Salle Ada');
verify('journée entière et bouton ignorés', parseEventLabel('Congés, toute la journée, lundi 11 janvier 2027') === null && parseEventLabel('09:00 à 10:00') === null, '| annulée', parseEventLabel('Annulé: Point, 10:00 à 11:00, lundi 11 janvier 2027').cancelled);

same('début de nom', ['PAR-Room-3.XX', 'LIL-Room-XXX', 'PAR-Room-3', 'LIL-*'].map(roomPrefix), ['PAR-Room-3.', 'LIL-Room-', 'PAR-Room-3', 'LIL-']);

const ev = (subject, d, h, place = '', more = {}) => ({ subject, start: at(2027, 0, d, h), end: at(2027, 0, d, h + 1), place, recurring: false, organizer: '', ...more });
const events = [ev('Daily', 11, 9), ev('Daily', 12, 9, 'PAR-Room-3.12'), ev('Daily', 13, 9, 'par-room-3.12; LIL-Room-Bleue'), ev('Rétro', 22, 14, '', { recurring: true }), ev('Déjeuner', 14, 12), ev('Daily', 11, 9), ev('Daily', 18, 9, '', { cancelled: true }), ev('Daily', 30, 9)];
const o = { prefixes: ['PAR-Room-3.', 'LIL-Room-'], from: at(2027, 0, 1), until: at(2027, 0, 29) };
const all = missingRooms(events, o);
same('récurrentes sans salle, site manquant seulement', all.missing.map((e) => [e.subject, new Date(e.start).getDate(), e.needs.length]), [['Daily', 11, 2], ['Daily', 12, 1], ['Rétro', 22, 2]]);
same('titres demandés, sans accents', missingRooms(events, { ...o, meetings: ['retro', 'dejeuner'] }).missing.map((e) => e.subject), ['Déjeuner', 'Rétro']);

const opt = (text, label = '') => ({ text, label });
same('disponibilités', parseRooms([opt('PAR-Room-3.10\nDisponible'), opt('PAR-Room-3.11\nIndisponible'), opt('PAR-Room-3.12 (8p)\nOccupé'), opt('', 'PAR-Room-3.13, Non disponible, 6 places'), opt('PAR-Room-3.14\nFree'), opt('PAR-Room-3.15'), opt('Ajouter « PAR »')], 'PAR-Room-3.'),
  [['PAR-Room-3.10', 'free'], ['PAR-Room-3.11', 'busy'], ['PAR-Room-3.12 (8p)', 'busy'], ['PAR-Room-3.13', 'busy'], ['PAR-Room-3.14', 'free'], ['PAR-Room-3.15', '']].map(([name, state]) => ({ name, state })));

const occ = (id, subject, d, free) => ({ ...ev(subject, d, 9), id, found: [{ prefix: 'P', free }] });
same('même salle pour la série, jamais deux fois au même moment', assignRooms([occ('1', 'Daily', 11, ['A', 'B']), occ('2', 'Daily', 12, ['B']), occ('3', 'Daily', 13, ['A', 'B']), occ('4', 'Revue', 11, ['B', 'C']), occ('5', 'Autre', 11, ['B'])]).map((x) => x.found[0].room), ['B', 'B', 'B', 'C', '']);

verify('adresse du formulaire', /^https:\/\/o\.test\/calendar\/0\/deeplink\/compose\?.*startdt=\d{4}-\d\d-\d\dT\d\d%3A\d\d%3A\d\dZ/.test(composeUrl('https://o.test', events[0])));
const t = at(2027, 0, 12, 9, 30);
verify('créneau reconnu', formShows('mar. 12/01/2027\n09:30', t) && formShows('Tue 1/12/2027 9:30 AM', t) && formShows('mardi 12 janvier 2027 de 9:30', t), '| autre jour', !formShows('13/01/2027 09:30', t), '| autre heure', !formShows('12/01/2027 19:30', t) && !formShows('12/01/2027 10:00', t));

const text = findingsText({ plan: assignRooms([occ('r1', 'Daily', 11, ['A', 'B'])]), considered: 3, total: 9, weeks: 2, warnings: ['x'], other: { 'LIL-': ['NOR-Room-1'] } });
verify('texte pour le modèle', /r1 \| lun\. 11 janv\. 2027, 09:00–10:00 \| Daily/.test(text) && /« P » : A \(aussi libres : B\)/.test(text) && /Attention : x/.test(text) && /Aucune salle ne commence par « LIL- »\. Outlook propose : NOR-Room-1/.test(text));
