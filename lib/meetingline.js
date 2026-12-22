// Fil chronologique des réunions (page meetings/) : agenda, enregistrements et conversations réunis, une ligne par réunion.
// Fonctions pures, sans DOM.
import { contextConv, eventContext, meetingContext, sameEvent } from './convcontext.js';

const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const EARLY = 15 * 60000; // un enregistrement lancé un peu avant l'heure est celui de la réunion

/**
 * Lignes triées de la plus ancienne à la plus lointaine : { key, start, end, title, people, ctx, event?, meeting?, conv? }.
 * `ctx` : le contexte à ouvrir. Un enregistrement rejoint sa réunion d'après leur conversation commune, sinon d'après l'heure et
 * le titre (ou l'heure seule, s'il n'y a qu'une réunion à ce moment-là).
 */
export function meetingLine({ events = [], meetings = [], convs = [] } = {}) {
  const rows = events.map((event) => ({ event, ctx: eventContext(event) }));
  // Réunions d'une conversation que l'agenda ne montre plus (plus anciennes, autre ordinateur, hors agenda).
  for (const conv of convs) {
    if (conv.archived || conv.private) continue;
    for (const ctx of conv.contexts || []) {
      if (ctx.kind === 'event' && ctx.start && !rows.some((r) => sameEvent(r.ctx, ctx))) rows.push({ ctx });
    }
  }
  for (const r of rows) r.conv = contextConv(r.ctx, convs);
  for (const meeting of [...meetings].sort((a, b) => a.startedAt - b.startedAt)) {
    const free = (r) => !r.meeting;
    const linked = meeting.convId && rows.find((r) => free(r) && r.conv?.id === meeting.convId);
    const during = rows.filter((r) => free(r) && !r.ctx.free && meeting.startedAt >= r.ctx.start - EARLY && meeting.startedAt < r.ctx.end);
    const row = linked || during.find((r) => fold(r.ctx.title) === fold(meeting.title)) || (during.length === 1 && !meeting.convId ? during[0] : null);
    const conv = contextConv(meetingContext(meeting), convs);
    if (row && (!conv || !row.conv || conv.id === row.conv.id)) { row.meeting = meeting; row.conv ||= conv; } else rows.push({ meeting, ctx: meetingContext(meeting), conv });
  }
  return rows.map((r) => {
    const { ctx, meeting } = r;
    const event = ctx.kind === 'event';
    const start = event ? ctx.start : meeting.startedAt;
    // Enregistrée et pas encore discutée : on part de sa transcription plutôt que de l'invitation.
    const open = event && meeting?.segments?.length && !r.conv ? meetingContext({ ...meeting, title: meeting.title || ctx.title }) : ctx;
    const said = [...new Set((meeting?.segments || []).map((s) => s.speaker).filter(Boolean))];
    return { ...r, key: `${start}-${ctx.ref}`, start, end: event ? ctx.end : start + (meeting.durationSec || 0) * 1000,
      title: (ctx.free && meeting?.title) || ctx.title, people: event && ctx.people?.length ? ctx.people : said, ctx: open };
  }).sort((a, b) => a.start - b.start || a.key.localeCompare(b.key));
}

/** Recherche : tous les mots, dans le titre, les participants et la conversation ; sans accents ni casse. */
export function matchesLine(row, query) {
  const hay = fold([row.title, ...(row.people || []), row.conv?.title].join(' '));
  return fold(query).split(' ').filter(Boolean).every((w) => hay.includes(w));
}
