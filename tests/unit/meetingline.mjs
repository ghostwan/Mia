// Fil des réunions : agenda, enregistrements et conversations réunis en une ligne par réunion.
import assert from 'node:assert/strict';
globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} } }, runtime: { getURL: (p) => p } };
const { meetingLine, matchesLine } = await import('../../lib/meetingline.js');
const { eventContext, contextConv, sameEvent, contextKey, freeMeetingContext, askedContext } = await import('../../lib/convcontext.js');

const H = 3600000; const T = new Date(2026, 11, 22, 10).getTime();
const ev = (id, subject, h, people = []) => ({ id, subject, start: T + h * H, end: T + (h + 1) * H, attendees: people });
const rec = (id, title, h, extra = {}) => ({ id, title, startedAt: T + h * H, durationSec: 1800, status: 'done', segments: [{ t: 0, speaker: 'Zoé', text: 'x' }], ...extra });
const msg = [{ role: 'user', text: 'q' }];
const events = [ev('e1', 'Point produit', 0, ['Alice']), ev('e2', 'Rétro', 3), ev('e3', 'Daily', 5), ev('e4', 'Atelier', 5)];
const convs = [
  { id: 'c2', updatedAt: 1, messages: msg, contexts: [eventContext(events[1])] },
  { id: 'c9', updatedAt: 1, messages: msg, contexts: [eventContext(ev('vieux', 'Comité', -24 * 20))] },
  { id: 'prive', private: true, messages: msg, contexts: [eventContext(ev('p', '1 to 1', -48))] },
];
const meetings = [
  rec('m1', '', 0.1),                       // seule réunion à cette heure : rejoint « Point produit »
  rec('m2', 'Autre titre', 3.2, { convId: 'c2' }), // même conversation que « Rétro »
  rec('m3', 'ATELIER', 5.1),                // deux réunions en même temps : le titre décide
  rec('m4', 'Imprévue', 8),                 // hors agenda
];
const rows = meetingLine({ events, meetings, convs });
const by = Object.fromEntries(rows.map((r) => [r.title, r]));
assert.equal(rows.length, 6);
assert.equal(by['Point produit'].meeting.id, 'm1'); assert.equal(by['Point produit'].ctx.kind, 'meeting'); // déjà dite : on part de la transcription
assert.equal(by['Rétro'].conv.id, 'c2'); assert.equal(by['Rétro'].meeting.id, 'm2');
assert.equal(by.Atelier.meeting.id, 'm3'); assert.equal(by.Daily.meeting, undefined);
assert.equal(by['Comité'].conv.id, 'c9'); assert.equal(by['Imprévue'].ctx.kind, 'meeting');
assert.ok(rows.every((r, i) => !i || rows[i - 1].start <= r.start));
assert.ok(matchesLine(by['Point produit'], 'alice pro') && matchesLine(by['Imprévue'], 'zoe') && !matchesLine(by.Daily, 'retro'));

// Séances d'une réunion récurrente au même identifiant : distinctes ; identifiant changé par une relecture : la même.
assert.ok(!sameEvent(eventContext(ev('s', 'Daily', 0)), eventContext(ev('s', 'Daily', 24))));
assert.ok(sameEvent(eventContext(ev('a', 'Daily', 0)), eventContext(ev('b', 'Daily', 0))));
assert.equal(contextConv(eventContext({ ...events[1], id: 'relu' }), convs).id, 'c2');
// Adresse d'ouverture : aller-retour, lien de réunion en https seulement.
const ctx = eventContext({ ...events[0], joinUrl: 'https://teams.test/j' });
const { kind, ref, title, ...data } = ctx;
assert.deepEqual(askedContext(`?${new URLSearchParams({ ctx: kind, ref, titre: title, data: JSON.stringify(data) })}`).ctx, ctx);
assert.equal(askedContext(`?${new URLSearchParams({ ctx: 'event', ref: 'x', titre: 'X', data: JSON.stringify({ start: 1, url: 'javascript:1' }) })}`).ctx.url, undefined);
assert.equal(askedContext('?ctx=event&ref=x&data=nimporte'), null);
assert.ok(freeMeetingContext(T).free && contextKey(freeMeetingContext(T)) !== contextKey(freeMeetingContext(T)));
console.log('fil des réunions : tout est bon', true);
