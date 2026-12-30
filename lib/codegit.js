// Développer avec Mia, enregistrer et envoyer (outils ajoutés à ceux de lib/code.js) : branche, commit, push. Toujours une carte, jamais
// d'accord pour la conversation. L'hôte natif (native/commit.mjs) refait la vérification avant d'écrire : si quelque chose a bougé depuis la
// carte, rien n'est fait. L'auteur est celui de git, sans mention ajoutée.
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(x).trim()).filter(Boolean);
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
const plural = (n, s) => `${n} ${s}${n > 1 ? 's' : ''}`;

/** Message sans mention d'un modèle comme auteur (« Co-authored-by: Copilot… », « Generated with Claude Code »), que certains agents ajoutent d'eux-mêmes. */
export const cleanMessage = (text) => String(text || '').split('\n').filter((l) => !/^\s*(co-authored-by|assisted-by|generated-by|claude-session|copilot-session)\s*:.*(claude|copilot|anthropic|openai|gpt|gemini|cursor)/i.test(l) && !/^\W*(generated|created|written|généré|écrit)\w* (with|by|avec|par) .*(claude|copilot|chatgpt|gemini|cursor)/i.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
const AUTHOR_KEY = 'selfAuthor'; // auteur des commits de Mia sur elle-même : « Mia », sauf autre nom choisi sur cet ordinateur
const savedAuthor = async () => String((await chrome.storage.local.get(AUTHOR_KEY))[AUTHOR_KEY] || 'Mia');

/** `tie` : { repoOf(a, ctx), host(req, { signal, progress }), GRANT } de lib/code.js. */
export const gitTools = (fn, { repoOf, host, GRANT }) => {
  const repo = { type: 'string', description: 'Nom du dépôt ouvert (facultatif s’il n’y en a qu’un)' };
  const granted = (a) => { if (!a[GRANT]) throw new Error("non validé par l'utilisateur."); return a[GRANT]; };
  const long = (ctx, prefix) => ({ signal: ctx.signal, progress: (t) => ctx.progress?.(`${prefix} : ${t}`) });
  const id = () => crypto.randomUUID().slice(0, 8);
  const branchOf = async (a, ctx) => { const r = await repoOf(a, ctx); return { r, p: await host({ op: 'branchPlan', dir: r.dir, name: a.name, from: a.from }) }; };
  const commitOf = async (a, ctx) => {
    const r = await repoOf(a, ctx); if (!cleanMessage(a.message)) throw new Error('message manque.');
    return { r, p: await host({ op: 'commitPlan', dir: r.dir, files: list(a.files), self: !!r.self }) };
  };
  return {
    code_branch: {
      def: fn('code_branch', "Ouvre une branche d'un dépôt ouvert, ou la crée si elle n'existe pas. Les modifications en cours suivent. Pour partir de la version distante à jour, donne from (ex. origin/main) ; sinon, elle part d'où l'on est. Suis la façon de nommer du dépôt (voir les branches citées dans l'historique, la clé du ticket).", {
        repo, name: { type: 'string', description: 'Nom de la branche' }, from: { type: 'string', description: 'Point de départ d’une nouvelle branche' } }, ['name']),
      label: (a) => `Branche ${clip(a.name, 70)}`,
      check: async (a, ctx) => { await branchOf(a, ctx); },
      confirm: async (a, ctx) => {
        const { r, p } = await branchOf(a, ctx); const made = p.kind === 'new';
        return { title: made ? `Créer une branche dans « ${r.name} » ?` : `Changer de branche dans « ${r.name} » ?`, action: made ? 'Créer et ouvrir' : 'Ouvrir', note: 'Sur cet ordinateur seulement. Vos modifications en cours suivent ; si elles gênent, rien ne change.',
          refused: "L'utilisateur ne veut pas de cette branche. Demande-lui sur laquelle travailler.",
          fields: [{ key: 'to', label: 'Branche', show: () => p.name }, { key: 'was', label: made ? 'À partir de' : 'Au lieu de', show: () => (made ? p.from || p.now : p.now) || 'la position actuelle' }], pin: { [GRANT]: { r, p } } };
      },
      run: async (a) => { const { r, p } = granted(a); const o = await host({ op: 'branch', dir: r.dir, name: p.name, from: p.from, kind: p.kind }); return `Branche « ${o.name} » ${o.kind === 'new' ? 'créée et ouverte' : 'ouverte'} dans ${r.name}.`; },
    },
    code_commit: {
      long: true,
      def: fn('code_commit', "Propose un commit dans un dépôt ouvert : l'utilisateur voit la branche, l'auteur, chaque fichier et sa différence, peut corriger le message, puis enregistre, discute ou refuse. Seuls les fichiers donnés y entrent. Un commit = un sujet qui se tient, vérifié (compilé ou testé) si c'est possible. Message dans la langue et la forme des derniers commits du dépôt, avec la clé du ticket si c'est l'usage ; pas de mention de toi. Regarde d'abord code_history avec current : n'y mets pas un travail en cours qui n'a rien à voir.", {
        repo, files: { type: 'array', items: { type: 'string' }, description: 'Chemins des fichiers modifiés, ajoutés ou supprimés' }, message: { type: 'string', description: 'Message de commit complet' } }, ['files', 'message']),
      label: (a) => `Commit : ${clip(String(a.message || '').split('\n')[0], 80)}`,
      check: async (a, ctx) => {
        const { r, p } = await commitOf(a, ctx);
        // Dépôt de Mia : sur la branche principale, seulement si le compte git d'ici peut y envoyer. Les autres contribuent par une branche.
        if (r.self && p.onMain && !(await host({ op: 'canPush', dir: r.dir })).may) throw new Error(`l'utilisateur n'a pas le droit d'envoyer sur « ${p.branch} » (ou cela n'a pas pu être vérifié) : pas de commit dessus. Propose-lui une branche avec code_branch, repo « Mia », nommée mia/<sujet> : les modifications suivent. Sans monter ni version ni build (le mainteneur le fait). Puis code_commit, code_push (sur son fork) et code_merge_request.`);
      },
      confirm: async (a, ctx) => {
        const { r, p } = await commitOf(a, ctx); const grant = { r, p, decision: '', comment: '', message: '', author: '' };
        return { title: `Commit dans ${r.name}`, action: 'Committer', fields: [], refused: "L'utilisateur n'a pas répondu : aucun commit.",
          commit: { ...p, repo: r.name, message: cleanMessage(a.message), ...(r.self ? { self: true, author: await savedAuthor() } : {}), decide: (decision, { comment = '', message = '', author = '' } = {}) => Object.assign(grant, { decision, comment: comment.trim(), message: cleanMessage(message), author: author.trim() }) }, pin: { [GRANT]: grant } };
      },
      run: async (a, ctx) => {
        const g = granted(a); if (!g.decision) throw new Error("non validé par l'utilisateur.");
        const message = g.message || cleanMessage(a.message); const title = `Commit : ${clip(message.split('\n')[0], 120)}`;
        const settle = ctx.code.record({ id: id(), kind: 'run', repo: g.r.name, title, status: 'wait' });
        if (g.decision === 'refuse') { settle({ status: 'refused', label: 'refusé' }); return "Refusé par l'utilisateur : aucun commit. Demande-lui ce qui ne va pas."; }
        if (g.decision === 'discuss') { settle({ status: 'discuss', label: 'à discuter', text: `Vous : ${g.comment}` }); return `Pas de commit : l'utilisateur veut en discuter. Il écrit : « ${g.comment} ». Réponds-lui ou corrige ce qu'il demande ; repropose le commit ensuite si sa remarque est claire.`; }
        try {
          const o = await host({ op: 'commit', dir: g.r.dir, files: g.p.files.map((f) => f.path), print: g.p.print, message, ...(g.r.self ? { self: true, author: g.author } : {}) }, long(ctx, 'Commit'));
          if (g.r.self && !o.stopped) await chrome.storage.local.set({ [AUTHOR_KEY]: g.author });
          if (o.stopped) { settle({ status: 'stopped', label: 'arrêté' }); return 'Arrêté par l’utilisateur : aucun commit.'; }
          settle({ status: 'done', label: o.id });
          return `Commit ${o.id} fait sur « ${o.branch} », auteur ${o.author}, ${plural(o.files, 'fichier')} : ${o.subject}\n${message === cleanMessage(a.message) ? '' : `L'utilisateur a corrigé le message :\n${message}\n`}${o.left ? `${plural(o.left, 'fichier')} encore modifié(s), hors de ce commit.` : 'Plus rien de modifié.'}\nPas encore envoyé : propose-le (code_push) si le travail est complet.`;
        } catch (e) { settle({ status: 'failed', label: 'non fait', text: e.message }); throw e; }
      },
    },
    code_push: {
      long: true,
      def: fn('code_push', "Envoie les commits de la branche ouverte vers la branche du même nom du dépôt distant (git push, jamais forcé). Quand l'utilisateur le demande ou l'accepte. Rend le lien de merge request que donne la forge.", { repo, fork: { type: 'string', description: 'Dépôt de Mia seulement, sans droit d’y écrire : adresse du fork de l’utilisateur, s’il te l’a donnée' } }, []),
      label: (a) => `Envoi${a.repo ? ` de ${clip(a.repo, 60)}` : ' des commits'}`,
      check: async (a, ctx) => { const r = await repoOf(a, ctx); await host({ op: 'pushPlan', dir: r.dir, self: !!r.self, fork: a.fork }, { signal: ctx.signal }); },
      confirm: async (a, ctx) => {
        const r = await repoOf(a, ctx); const p = await host({ op: 'pushPlan', dir: r.dir, self: !!r.self, fork: a.fork }, { signal: ctx.signal });
        return { title: p.onMain ? `Envoyer directement sur « ${p.branch} », la branche principale ?` : `Envoyer « ${p.branch} » ?`, action: p.onMain ? `Envoyer sur ${p.branch}` : 'Envoyer',
          note: p.onMain ? 'Ces commits seront tout de suite dans la branche principale, sans relecture. Pour une merge request, demandez plutôt une branche à Mia.' + (r.self ? ' L’envoi se fait avec le compte connecté à git sur cet ordinateur : vérifiez que c’est le bon.' : '') : `${p.fork ? `Sur le fork, faute de droit sur le dépôt de Mia.${p.add ? ' Il sera ajouté sous le nom « fork ».' : ''} ` : ''}${r.self ? 'Dépôt public de Mia. L’envoi se fait avec le compte connecté à git sur cet ordinateur : vérifiez que c’est le bon.' : 'Vos collègues verront ces commits.'}${p.isNew ? ' La branche sera créée sur le dépôt distant.' : ''}`,
          refused: "L'utilisateur n'a pas voulu envoyer : rien n'est parti.",
          fields: [{ key: 'to', label: 'Vers', show: () => p.url }, { key: 'log', label: `${plural(p.commits.length, 'commit')}${p.more ? ', et d’autres' : ''}`, long: true, rows: Math.min(8, p.commits.length + 1), show: () => p.commits.join('\n') }], pin: { [GRANT]: { r, p } } };
      },
      run: async (a, ctx) => {
        const { r, p } = granted(a); const settle = ctx.code.record({ id: id(), kind: 'run', repo: r.name, title: `git push ${p.branch}`, status: 'wait' });
        try {
          const o = await host({ op: 'push', dir: r.dir, head: p.head, branch: p.branch, print: p.print, there: p.there, self: !!r.self, fork: a.fork }, long(ctx, 'Envoi'));
          if (o.stopped) { settle({ status: 'stopped', label: 'arrêté' }); return 'Arrêté par l’utilisateur. L’envoi a pu aboutir quand même : vérifie avec code_open.'; }
          settle({ status: 'done', label: 'envoyé' });
          return `${plural(o.sent, 'commit')} envoyé(s) sur « ${o.branch} » (${o.url}).${o.link ? `\nLien donné par la forge pour la merge request, à montrer à l'utilisateur : ${o.link}` : ''}`;
        } catch (e) { settle({ status: 'failed', label: 'refusé', text: e.message }); throw e; }
      },
    },
  };
};
