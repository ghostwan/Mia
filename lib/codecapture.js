// Développer avec Mia, photo ou vidéo de l'écran d'un appareil (native/capture.mjs), à joindre à une merge request. À valider à chaque
// fois : tout l'écran est pris, notifications comprises. Le fichier reste sur cet ordinateur ; le modèle n'en reçoit que le nom.
import { platformOf } from './coderun.js';

export const CAPTURE_MAX = 180; // secondes, limite de l'hôte
/** Vidéos en cours : id de la capture → { since, end() }. */
export const recording = new Map();
/** Captures faites depuis l'ouverture de cette page : montrées d'office. */
export const fresh = new Set();

const sizeText = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} Ko` : `${(n / 1e6).toFixed(1).replace('.', ',')} Mo`);
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const isVideo = (p) => p.media === 'video';

/** À dire au modèle, puis à l'utilisateur, quand la merge request se rédige : ce qu'il y aura à glisser. */
export const captureNames = (captures) => captures.map((p) => `${p.file} (${isVideo(p) ? `vidéo, ${p.label}` : 'photo'})`).join(', ');

/** Aperçu : le fichier, lu sur l'ordinateur par l'hôte. */
export async function readCapture(p, host) {
  const parts = []; await host({ op: 'captureRead', file: p.file }, { onData: (b) => parts.push(Uint8Array.from(atob(b), (c) => c.charCodeAt(0))) });
  return new Blob(parts, { type: isVideo(p) ? 'video/mp4' : 'image/png' });
}

/** `tie` : { repoOf(a, ctx), host(req, options), GRANT } de lib/code.js. */
export const captureTools = (fn, { repoOf, host, GRANT }) => ({
  code_capture: {
    long: true,
    def: fn('code_capture', "Photo ou vidéo de l'écran d'un appareil Android (téléphone, émulateur) ou d'un simulateur iOS allumé, pour montrer que ça marche dans une merge request. Pour une vidéo, dis d'abord à l'utilisateur les gestes à faire : il les fait lui-même, puis clique « Terminer » (3 minutes au plus, sans le son) ; l'outil rend la main ensuite. Le fichier reste sur son ordinateur, tu ne le vois pas.", {
      repo: { type: 'string', description: 'Nom du dépôt ouvert (facultatif s’il n’y en a qu’un)' }, platform: { type: 'string', enum: ['android', 'ios'], description: 'Seulement si le dépôt a les deux' },
      media: { type: 'string', enum: ['photo', 'video'] }, device: { type: 'string', description: 'Appareil (numéro donné par code_app, action list), s’il y en a plusieurs' } }, ['media']),
    label: (a) => (a.media === 'video' ? 'Vidéo de l’écran' : 'Photo de l’écran'),
    check: async (a, ctx) => { await repoOf(a, ctx); if (!['photo', 'video'].includes(a.media)) throw new Error('media : photo ou video.'); },
    confirm: async (a, ctx) => {
      const r = await repoOf(a, ctx); const video = a.media === 'video';
      return { title: video ? 'Filmer l’écran de l’appareil ?' : 'Photographier l’écran de l’appareil ?', action: video ? 'Filmer' : 'Photographier',
        note: `Tout l’écran est pris, notifications comprises. ${video ? 'Faites vos gestes, puis « Terminer » (3 minutes au plus, sans le son). ' : ''}Le fichier reste sur cet ordinateur et n’est pas envoyé au modèle.`,
        refused: "L'utilisateur n'a pas voulu de cette capture : rien n'a été pris. Ne la repropose pas.",
        fields: [{ key: 'what', label: 'Appareil', show: () => a.device || 'celui qui est branché ou allumé' }], pin: { [GRANT]: r } };
    },
    run: async (a, ctx) => {
      const r = a[GRANT]; if (!r) throw new Error("non validé par l'utilisateur."); const video = a.media === 'video';
      const platform = await platformOf(host, a, r); const id = crypto.randomUUID().slice(0, 8);
      const settle = ctx.code.record({ id, kind: 'capture', media: a.media, repo: r.name, title: video ? 'Vidéo de l’écran' : 'Photo de l’écran', status: 'wait' });
      // Bouton d'arrêt du chat pendant une vidéo : elle se termine et se garde, comme avec « Terminer ».
      const cancel = new AbortController(); const ending = new AbortController();
      const halt = () => (recording.has(id) ? ending : cancel).abort();
      if (ctx.signal?.aborted) halt(); ctx.signal?.addEventListener('abort', halt);
      const begun = () => { if (recording.has(id)) return; recording.set(id, { since: Date.now(), end: () => ending.abort() }); ctx.progress?.('Vidéo en cours : faites vos gestes, puis « Terminer »'); settle({ status: 'rec' }); };
      let o;
      try {
        o = await host({ op: 'capture', dir: r.dir, platform, video, device: a.device }, { signal: cancel.signal, finish: ending.signal, progress: (t) => ctx.progress?.(`${video ? 'Vidéo' : 'Photo'} : ${t}`), onLog: ({ rows }) => { if (rows.some((x) => x.rec)) begun(); } });
      } catch (e) { recording.delete(id); settle({ status: 'failed', label: 'non prise', text: e.message }); throw e; } finally { recording.delete(id); ctx.progress?.(video ? 'Vidéo de l’écran' : 'Photo de l’écran'); ctx.signal?.removeEventListener('abort', halt); }
      if (o.stopped) { settle({ status: 'stopped', label: 'annulée' }); return 'Arrêté par l’utilisateur : aucune capture.'; }
      fresh.add(id); const label = [video && clock(o.seconds), sizeText(o.size)].filter(Boolean).join(' · ');
      settle({ status: 'done', label, file: o.file });
      return `${video ? 'Vidéo' : 'Photo'} prise sur ${o.device} : ${o.file} (${label}).${o.full ? ' Arrêtée à la limite de 3 minutes.' : ''} L'utilisateur la voit sous ta réponse, avec un bouton pour retrouver le fichier. Tu ne l'as pas vue : ne dis pas ce qu'elle montre. Pour une merge request, c'est lui qui la glisse dans la description.`;
    },
  },
});
