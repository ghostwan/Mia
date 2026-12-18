// Mise en forme du texte copié, partagée par l'enregistreur et le service worker (menu de l'icône).

const clock = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
export const dateFr = (ts) => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(ts);

/** Texte à coller : « [mm:ss] Prénom : texte ». Les prises de parole consécutives d'une même personne sont regroupées. */
export function transcriptText(segments, { times = true } = {}) {
  const lines = [];
  let last = null;
  for (const seg of segments) {
    if (last && last.speaker === seg.speaker) { last.text += ` ${seg.text}`; continue; }
    last = { t: seg.t, speaker: seg.speaker, text: seg.text };
    lines.push(last);
  }
  return lines.map((l) => `${times ? `[${clock(l.t)}] ` : ''}${l.speaker ? `${l.speaker} : ` : ''}${l.text}`).join('\n');
}

const low = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Légende des personnes qui parlent : nom affiché → nom complet (annuaire `people` : [{ full, nick }]). */
export function peopleLegend(segments = [], people = []) {
  const spoken = new Set(segments.map((s) => low(s.speaker)).filter(Boolean));
  const rows = people.filter((p) => spoken.has(low(p.nick)) && low(p.nick) !== low(p.full)).map((p) => `${p.nick} = ${p.full}`);
  return rows.length ? `Personnes (nom affiché = nom complet) : ${rows.join(' ; ')}` : '';
}

/** Transcription complète d'une réunion, avec son titre, sa date, sa durée et, si l'annuaire est donné, la légende des noms. */
/**
 * Précisions de l'utilisateur sur une réunion (m.notes, facultatif : [{ text, at }]) : ce que la transcription a fait
 * mal comprendre. Jointes à toute lecture de la transcription, elles priment sur elle. '' sans précision.
 */
export const notesText = (m) => (m.notes?.length
  ? `Précisions de l'utilisateur sur cette réunion (elles priment sur la transcription) :\n${m.notes.map((n) => `- ${n.text}`).join('\n')}`
  : '');

export const fullText = (m, { times = true, people = [] } = {}) => [
  `Transcription de la réunion « ${m.title || 'sans titre'} » — ${dateFr(m.startedAt)}${m.durationSec ? ` (${Math.max(1, Math.round(m.durationSec / 60))} min)` : ''}`,
  notesText(m),
  peopleLegend(m.segments, people),
  transcriptText(m.segments, { times }),
].filter(Boolean).join('\n\n');
