// Continuer dans une nouvelle conversation : un bug sorti d'une investigation, ou un fil devenu trop lourd. Le modèle écrit de quoi
// reprendre, l'utilisateur relit et corrige sur la carte, et la nouvelle conversation part de ce résumé (même mécanique que « /compact » :
// message `compact`, avec `from` pour revenir à l'origine). L'ancienne ne change pas. Avec « Développer avec Mia », sans réglage à elle.
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };

/** Premier message de la nouvelle conversation. `was` : { id, title } de l'ancienne. */
export const handoffMessage = ({ summary }, was, at = Date.now()) => ({ role: 'assistant', compact: true, at, text: summary, from: was,
  api: `Reprise d'une autre conversation${was.title ? ` (« ${clip(was.title, 100)} »)` : ''}. Voici ce qu'il faut en savoir, relu par l'utilisateur ; ce qui n'y est pas ne t'est pas connu :\n\n${summary}` });

/** Outil du chat ; `ctx.handoff({ title, summary })` ouvre la conversation (sidepanel.js). */
export const handoffTools = (fn) => ({
  new_conversation: {
    def: fn('new_conversation', "Ouvre une nouvelle conversation qui reprend un sujet de celle-ci, avec un résumé que l'utilisateur relit d'abord. Quand il le demande. Tu peux aussi le lui proposer, en une phrase et une seule fois, quand une investigation débouche sur un bug précis à corriger ou que la conversation est devenue très longue. Les dépôts ouverts suivent. La nouvelle conversation ne saura que ce que tu écris.", {
      title: { type: 'string', description: 'Titre court : ticket s’il existe, et le problème' },
      summary: { type: 'string', description: "Markdown, une page au plus, seulement ce qui concerne ce sujet : symptôme et façon de le reproduire ; ce qui est établi, et comment (fichiers et lignes, versions, commits, journaux utiles mot pour mot) ; cause supposée, dite comme telle ; pistes écartées et pourquoi ; ce qui est déjà prêt, avec son chemin (branche, copie de travail, fichier compilé) ; liens ; prochaine étape. Aucun jeton ni mot de passe." },
    }, ['title', 'summary']),
    label: (a) => `Nouvelle conversation : ${clip(a.title, 80)}`,
    check: async (a) => { if (!String(a.title || '').trim() || String(a.summary || '').trim().length < 40) throw new Error('donne un titre et un résumé assez complet pour reprendre sans cette conversation.'); },
    confirm: { title: 'Continuer dans une nouvelle conversation ?', action: 'Ouvrir', note: 'Mia n’y saura que ce résumé : corrigez-le si besoin. Cette conversation reste telle quelle.',
      refused: "L'utilisateur préfère continuer ici : ne le repropose pas.",
      fields: [{ key: 'title', label: 'Titre' }, { key: 'summary', label: 'Ce qui est repris', long: true, rows: 14 }] },
    run: async (a, ctx) => { await ctx.handoff({ title: clip(a.title, 120), summary: String(a.summary).trim() }); return 'Nouvelle conversation ouverte, avec ce résumé et les dépôts ouverts ici. Ne poursuis pas ce sujet dans celle-ci : termine en une phrase.'; },
  },
});
