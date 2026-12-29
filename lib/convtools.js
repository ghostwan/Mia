// Outils du chat sur les conversations passées : chercher, lister, lire. Une période (« l'an dernier », « en mars ») couvre aussi les
// anciennes, gardées seulement dans le dépôt GitHub (lib/oldchats.js) : elles y sont relues, sans revenir sur l'ordinateur.
import { getConversations, getConversation } from './storage.js';
import { getOldConversations, readOldConversation } from './oldchats.js';
import { stampOf } from './lock.js';

export const PAGE = 40;       // conversations détaillées par appel de list_conversations
export const FETCH_MAX = 200; // anciennes relues par appel de search_conversations
const cache = new Map();      // relues dans cette page de Mia : id → { stamp, conv }

const DAY = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/;
/** Période demandée en millisecondes : « 2025 », « 2025-03 » ou « 2025-03-14 » (heure de l'ordinateur), fin comprise. Erreur si illisible. */
export function period({ from, to } = {}) {
  const edge = (v, end) => {
    if (!v) return null;
    const m = DAY.exec(String(v).trim());
    const [y, mo, d] = m ? [+m[1], m[2] && +m[2], m[3] && +m[3]] : [];
    if (!m || mo < 1 || mo > 12 || d < 1 || d > 31) throw new Error(`Date « ${v} » illisible : AAAA, AAAA-MM ou AAAA-MM-JJ.`);
    if (!end) return new Date(y, (mo || 1) - 1, d || 1).getTime();
    return (d ? new Date(y, mo - 1, d + 1) : mo ? new Date(y, mo, 1) : new Date(y + 1, 0, 1)).getTime() - 1;
  };
  const start = edge(from, false); const stop = edge(to, true);
  if (start === null && stop === null) return null;
  const range = { start: start ?? 0, end: stop ?? Date.now() };
  if (range.start > range.end) throw new Error('Période vide : « from » est après « to ».');
  return range;
}
/** Conversation menée au moins en partie pendant la période : de sa création à son dernier message. */
export const within = (c, range) => !range || (stampOf(c) >= range.start && (c.createdAt || stampOf(c)) <= range.end);

/** Anciennes conversations avec leurs messages, relues à plusieurs ; { list, failed, error }. */
async function fetchOld(cards, { progress, signal } = {}) {
  const out = new Map(); let done = 0; let failed = 0; let error = '';
  const queue = [...cards];
  const worker = async () => {
    for (let card = queue.shift(); card && !signal?.aborted; card = queue.shift()) {
      try {
        let hit = cache.get(card.id);
        if (hit?.stamp !== stampOf(card)) {
          const conv = await readOldConversation(card.id);
          if (!conv) throw new Error('introuvable');
          hit = { stamp: stampOf(card), conv: { ...conv, messages: conv.messages.map(({ role, text }) => ({ role, text })) } };
          cache.set(card.id, hit);
          if (cache.size > 2 * FETCH_MAX) cache.delete(cache.keys().next().value);
        }
        out.set(card.id, { ...hit.conv, old: true });
      } catch (e) { failed++; error ||= e.message; }
      progress?.(`Anciennes conversations : ${++done} sur ${cards.length} relues dans le dépôt GitHub…`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, cards.length) }, worker));
  return { list: cards.map((c) => out.get(c.id)).filter(Boolean), failed, error };
}
const failure = ({ failed, error }) => (failed ? `\n\n⚠ ${failed} ancienne(s) conversation(s) non relue(s) dans le dépôt : ${error} Dis-le à l'utilisateur.` : '');

const RANGE = {
  from: { type: 'string', description: 'Début de la période : AAAA, AAAA-MM ou AAAA-MM-JJ. « L’an dernier » : from et to = l’année précédente' },
  to: { type: 'string', description: 'Fin de la période, comprise (mêmes formats)' },
};

// Le lien exact, une fois par résultat : sans lui, le modèle compose l'adresse. Seul ?conv= est cliquable (lib/markdown.js).
const citing = (id) => `\n\n(Pour citer ${id ? 'cette' : 'une'} conversation : [titre](${chrome.runtime.getURL(`sidepanel/sidepanel.html?conv=${id || 'ID'}`)})${id ? '' : ', où ID est son identifiant'}.)`;

/** `fn` : définition d'un outil ; `norm`, `clip` : ceux de lib/tools.js. Les fils privés (1 to 1) n'y figurent jamais. */
export function conversationTools(fn, { norm, clip }) {
  const visible = async (ctx) => {
    const here = await getConversations();
    const ok = (c) => c.id !== ctx?.excludeConvId && !c.private;
    return { here: here.filter(ok), old: (await getOldConversations(here)).filter(ok) };
  };
  const where = (c) => (c.pageKeys?.[0] ? `page : ${clip(c.pageTitle || c.pageKeys[0], 80)}` : 'chat global');
  const span = (a) => (a.from || a.to ? ` (${[a.from && `depuis ${a.from}`, a.to && `jusqu’à ${a.to}`].filter(Boolean).join(' ')})` : '');
  return {
    search_conversations: {
      def: fn('search_conversations', "Cherche dans les conversations précédentes de l'utilisateur avec Mia (tous les chats, globaux ou liés à une page). À utiliser pour retrouver une information déjà discutée ou notée. Avec une période (from, to), le contenu des anciennes conversations, gardées dans son dépôt GitHub, est fouillé aussi ; sans période, seulement leur titre.",
        { query: { type: 'string', description: 'Mots-clés à retrouver' }, ...RANGE }, ['query']),
      label: (a) => `Conversations Mia : « ${clip(a.query, 50)} »${span(a)}`,
      run: async (a, ctx) => {
        const words = norm(a.query).split(/\s+/).filter((w) => w.length > 1);
        if (!words.length) return 'Requête vide.';
        let range; try { range = period(a); } catch (e) { return e.message; }
        const fmt = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' });
        const { here, old } = await visible(ctx);
        const cards = old.filter((c) => within(c, range));
        const read = range ? await fetchOld(cards.slice(0, FETCH_MAX), ctx) : { list: [], failed: 0 };
        const hits = [];
        for (const conv of [...here.filter((c) => within(c, range)), ...read.list]) {
          for (const m of conv.messages) {
            const text = norm(m.text);
            const found = words.filter((w) => text.includes(w)).length;
            if (!found) continue;
            const at = Math.max(0, text.indexOf(words.find((w) => text.includes(w))) - 150);
            hits.push({
              score: found / words.length + (norm(conv.title).includes(words[0]) ? 0.2 : 0),
              line: `[${fmt.format(conv.updatedAt)}] « ${clip(conv.title, 70)} » (id ${conv.id}, ${where(conv)}) — ${m.role === 'user' ? 'utilisateur' : 'Mia'} : ${clip(String(m.text || '').slice(at, at + 700), 600)}`,
            });
          }
        }
        if (!range) {
          for (const c of cards) {
            const found = words.filter((w) => norm(c.title).includes(w)).length;
            if (found) hits.push({ score: found / words.length, line: `[${fmt.format(c.updatedAt)}] « ${clip(c.title, 70)} » (id ${c.id}, ancienne : read_conversation la relit)` });
          }
        }
        hits.sort((x, y) => y.score - x.score);
        const note = !range && cards.length ? `\n\n(${cards.length} ancienne(s) conversation(s) cherchée(s) par leur titre seulement ; donne une période, from et to, pour fouiller leur contenu.)`
          : cards.length > FETCH_MAX ? `\n\n(Période trop large : ${cards.length - FETCH_MAX} anciennes conversations, les plus reculées, n'ont pas été fouillées. Relance sur une période plus courte.)` : '';
        return (hits.slice(0, range ? 20 : 10).map((h) => h.line).join('\n\n') || 'Aucune conversation ne correspond.') + note + failure(read) + (hits.length ? citing() : '');
      },
    },
    list_conversations: {
      def: fn('list_conversations', "Liste les conversations de l'utilisateur avec Mia (tous ses chats, globaux ou liés à une page) avec un extrait de chacune : les récentes (days), ou celles d'une période (from, to) même lointaine, relues dans son dépôt GitHub au besoin. À utiliser pour passer en revue ce qu'il a demandé, décidé ou noté (« ce qu'on a fait l'an dernier », to-do list). Une longue période vient par pages : lis-les toutes avant d'en faire un bilan.",
        { days: { type: 'integer', description: 'Nombre de jours en arrière (défaut 14) ; ignoré avec from ou to' }, ...RANGE, page: { type: 'integer', description: 'Page d’une longue liste (défaut 1)' } }),
      label: (a) => (a.from || a.to ? `Conversations Mia${span(a)}${a.page > 1 ? `, page ${a.page}` : ''}` : `Conversations Mia des ${a.days || 14} derniers jours`),
      max: 30000,
      run: async (a, ctx) => {
        let range; try { range = period(a) || { start: Date.now() - (a.days || 14) * 86400000, end: Infinity }; } catch (e) { return e.message; }
        const fmt = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short' });
        const { here, old } = await visible(ctx);
        const all = [...here, ...old].filter((c) => within(c, range)).sort((x, y) => stampOf(y) - stampOf(x));
        if (!all.length) return a.from || a.to ? 'Aucune conversation dans cette période.' : 'Aucune conversation récente.';
        const pages = Math.ceil(all.length / PAGE);
        const page = Math.min(Math.max(1, Math.round(a.page) || 1), pages);
        const slice = all.slice((page - 1) * PAGE, page * PAGE);
        const read = await fetchOld(slice.filter((c) => c.old), ctx);
        const full = new Map(read.list.map((c) => [c.id, c]));
        // Longue liste : extraits plus courts, pour que la page tienne dans la réponse de l'outil.
        const [ask, answer] = slice.length > 20 ? [90, 220] : [120, 350];
        const lines = slice.map((x) => {
          const c = full.get(x.id) || x;
          const asked = c.messages.filter((m) => m.role === 'user').map((m) => clip(m.text, ask)).slice(0, 4).join(' / ');
          const last = [...c.messages].reverse().find((m) => m.role === 'assistant');
          return `id ${c.id} | ${fmt.format(c.updatedAt)} | « ${clip(c.title, 70)} » | ${where(c)}${c.messages.length ? `\n   demandes : ${asked}\n   dernière réponse : ${clip(last?.text, answer)}` : ''}`;
        });
        const more = page < pages ? ` Suite : page ${page + 1}.` : '';
        return `${pages > 1 ? `${all.length} conversations, page ${page} sur ${pages}.${more}\n\n` : ''}${lines.join('\n')}${failure(read)}${citing()}`;
      },
    },
    read_conversation: {
      def: fn('read_conversation', 'Lit en entier une conversation Mia précédente, même ancienne.',
        { id: { type: 'string', description: 'Identifiant de la conversation (voir list_conversations)' } }, ['id']),
      label: (a, extra) => `Conversation Mia « ${clip(extra?.title || a.id, 50)} »`,
      prepare: async (a) => { const c = await getConversation(a.id) || (await getOldConversations()).find((x) => x.id === a.id); return { title: c && !c.private ? c.title : undefined }; },
      max: 30000,
      run: async (a) => {
        let c; try { c = await readOldConversation(a.id); } catch (e) { return `Conversation non relue : ${e.message}`; }
        if (!c || c.private) return 'Conversation introuvable.';
        return `« ${c.title} »${c.pageKeys?.[0] ? ` — page : ${c.pageKeys[0]}` : ''}${citing(c.id)}\n\n${c.messages.map((m) => `${m.role === 'user' ? 'Utilisateur' : 'Mia'} : ${clip(m.text, 4000)}`).join('\n\n')}`;
      },
    },
  };
}
