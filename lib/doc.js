// Documents Mia (expérimental `docs`), sans DOM : une réponse devient un document que l'utilisateur et Mia écrivent ensemble.
// Le document EST cette réponse : son texte reste `msg.text`, dans sa conversation (tout ce qu'une réponse sait faire marche
// donc aussi), et `msg.doc` (facultatif : absent = simple réponse) garde { at, versions: [{ text, at, last, by, label }] } ;
// une version est le texte d'avant le changement `label`, fait par `by` ('mia' ou 'moi'). Un document par conversation.
// L'affichage est dans sidepanel/docview.js.
import { pinTitle } from './pins.js';

export const docsOn = (settings) => !!settings?.experimental?.docs;
export const docMessage = (conv) => conv?.messages?.find((m) => m.doc && m.role === 'assistant') || null;

const VERSIONS_MAX = 20;
const VERSIONS_CHARS = 400_000;
const SAME_WRITING = 10 * 60_000; // ce que l'utilisateur écrit d'affilée ne fait qu'une version

/** Titre : le premier intertitre du document, sinon celui de la conversation. */
export function docTitle(conv, msg = docMessage(conv)) {
  return /^#{1,6}\s+\S/m.test(msg?.text || '') || !conv?.title ? pinTitle(msg?.text) : conv.title;
}

/** `doc` avec le texte d'avant un changement rangé dans ses versions. */
export function pushVersion(doc, { text, by, label = '', at = Date.now() }) {
  const versions = [...(doc?.versions || [])];
  const last = versions.at(-1);
  if (by === 'moi' && last?.by === 'moi' && last.label === label && at - (last.last || last.at) < SAME_WRITING) versions[versions.length - 1] = { ...last, last: at };
  else versions.push({ text, at, by, label });
  let size = versions.reduce((n, v) => n + v.text.length, 0);
  while (versions.length > 1 && (versions.length > VERSIONS_MAX || size > VERSIONS_CHARS)) size -= versions.shift().text.length;
  return { ...doc, versions };
}

const clip = (s, n = 80) => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };

/** Texte du document une fois les changements demandés par le modèle faits ; lève une erreur qui lui dit quoi corriger. */
export function applyEdits(text, { edits, append, content } = {}) {
  const list = Array.isArray(edits) ? edits : [];
  const whole = typeof content === 'string' && content.trim();
  if (whole && (list.length || append)) throw new Error('donne soit content (tout le document), soit edits et append, pas les deux.');
  if (whole) return content.trim();
  let out = text;
  list.forEach((e, i) => {
    const find = String(e?.find ?? '');
    if (!find.trim()) throw new Error(`edits[${i}] : find est vide. Pour ajouter à la fin, utilise append.`);
    if (typeof e.replace !== 'string') throw new Error(`edits[${i}] : replace manque ('' pour supprimer le passage).`);
    const parts = out.split(find);
    if (parts.length === 1) throw new Error(`edits[${i}] : « ${clip(find)} » ne figure pas dans le document. Recopie le passage exactement, mise en forme comprise. Aucun changement n'a été fait.`);
    if (parts.length > 2) throw new Error(`edits[${i}] : « ${clip(find)} » y figure ${parts.length - 1} fois. Prends un passage plus long, unique. Aucun changement n'a été fait.`);
    out = parts.join(e.replace);
  });
  if (String(append || '').trim()) out = `${out.trimEnd()}\n\n${String(append).trim()}`;
  if (!out.trim()) throw new Error('le document serait vide.');
  if (out === text) throw new Error('aucun changement demandé : le document est resté tel quel.');
  return out;
}

const LIST = /^\s*(?:[-*+]|\d+[.)])\s+/;
/**
 * Insère `piece` sous le bloc affiché `block` (0 = le premier ; -1 = tout en haut). `count` : nombre de blocs que donne un
 * Markdown une fois affiché (le DOM est à l'appelant). Une puce écrite sous une liste la prolonge.
 */
export function insertAfter(text, block, piece, count) {
  const add = piece.trim();
  if (!add) return text;
  const lines = text.split('\n');
  const head = (n) => lines.slice(0, n).join('\n');
  const total = count(text);
  let at = 0;
  if (block >= total - 1) at = lines.length;
  else if (block >= 0) {
    let low = 0, high = lines.length; // le plus de lignes qui n'affichent encore que ces blocs-là
    while (low < high) { const mid = (low + high + 1) >> 1; if (count(head(mid)) <= block + 1) low = mid; else high = mid - 1; }
    // Jamais au milieu d'un tableau ou d'un bloc de code dont seul le début a été compté.
    while (low > 0 && (count(head(low)) !== block + 1 || count(head(low)) + count(lines.slice(low).join('\n')) !== total)) low--;
    at = low || lines.length;
  }
  const before = head(at).trimEnd(), after = lines.slice(at).join('\n').replace(/^(?:[ \t]*\n)+/, '');
  const [first, last] = [add.split('\n')[0], add.split('\n').at(-1)];
  const glue = (a, b) => (LIST.test(a) && LIST.test(b) ? '\n' : '\n\n');
  return [before, before && glue(before.split('\n').at(-1), first), add, after.trim() && glue(last, after.split('\n')[0]), after.trim() ? after : ''].filter(Boolean).join('');
}

const RULES = `- Une demande qui porte sur son contenu, ou une information nouvelle qui le concerne, se traduit par un appel à edit_document : jamais par le document, ou un passage, réécrit dans ta réponse. Retouche seulement ce qui doit changer.
- Ce que l'utilisateur a écrit ou corrigé lui-même reste, sauf s'il demande de le changer. Le texte ci-dessous fait foi, même s'il diffère de ce que tu as annoncé (il a pu annuler ou corriger) : ne remets pas de toi-même ce qui n'y est plus.
- Les balises <u>, <b>, <i> et <span color="…"> sont sa mise en forme (les couleurs sont ses repères) : garde-les autour des passages que tu retouches.
- Le document fait, réponds en une phrase courte : ce qui a changé. À une question qui ne demande pas de changement, réponds normalement, sans toucher au document.`;

/** Ce que le modèle reçoit avec chaque message : le document, ou un simple rappel s'il l'a déjà tel quel (`known`). */
export const docBlock = (title, text, known = false) => (known
  ? `[Document Mia ouvert : « ${title} », inchangé depuis ta dernière réponse. Il se modifie toujours avec edit_document ; réponds ensuite en une phrase.]`
  : `[Document Mia ouvert : « ${title} ». L'utilisateur et toi l'écrivez ensemble ; c'est lui qu'il a sous les yeux, pas le fil des réponses.
${RULES}]
<document>
${text}
</document>`);
/** À la place du document dans l'historique : son texte, qui change, n'accompagne que le dernier message. */
export const docPointer = (title) => `[Ici, ta réponse devenue le document « ${title} » : son texte à jour accompagne le dernier message de l'utilisateur.]`;

/** Contenu d'un message (texte ou parties) précédé du bloc du document. */
export const withDoc = (content, block) => (Array.isArray(content) ? [{ type: 'text', text: block }, ...content] : `${block}\n\n${content ?? ''}`);

/** Outil du modèle ; `ctx.doc` vient du chat : { text(), edit(args) }, text() null sans document ouvert. */
export const docTools = (fn) => ({
  edit_document: {
    def: fn('edit_document', "Modifie le document Mia ouvert dans cette conversation (voir « Document Mia ouvert »). Le changement s'affiche aussitôt ; l'utilisateur peut l'annuler et l'ancienne version est gardée. Sans document ouvert, ne l'utilise pas.", {
      summary: { type: 'string', description: 'Ce qui change, en quelques mots, montré à l\'utilisateur (« Ajout des risques »)' },
      edits: { type: 'array', description: 'Retouches ciblées, faites dans l\'ordre', items: { type: 'object', properties: {
        find: { type: 'string', description: 'Passage exact du document (Markdown), présent une seule fois' },
        replace: { type: 'string', description: 'Ce qui le remplace ; vide pour le supprimer. Pour insérer, reprends le passage et ajoute avant ou après' },
      }, required: ['find', 'replace'] } },
      append: { type: 'string', description: 'Texte Markdown à ajouter à la fin' },
      content: { type: 'string', description: 'Le document entier, seulement s\'il est à refondre' },
    }, ['summary']),
    label: (a) => `Document : ${clip(a.summary || 'modification')}`,
    check: (a, ctx) => {
      const text = ctx.doc.text();
      if (text === null) throw new Error("aucun document n'est ouvert dans cette conversation : réponds dans le chat. L'utilisateur en crée un avec « En faire un document », sous une réponse.");
      applyEdits(text, a);
    },
    run: (a, ctx) => ctx.doc.edit(a),
  },
});
