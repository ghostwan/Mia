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

/** Transcription complète d'une réunion, avec son titre, sa date et sa durée. */
export const fullText = (m, { times = true } = {}) => `Transcription de la réunion « ${m.title || 'sans titre'} » — ${dateFr(m.startedAt)}${m.durationSec ? ` (${Math.max(1, Math.round(m.durationSec / 60))} min)` : ''}\n\n${transcriptText(m.segments, { times })}`;
