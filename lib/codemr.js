// Développer avec Mia, merge request (ou pull request GitHub) : Mia la rédige selon le modèle de l'équipe, l'utilisateur relit titre, cible
// et description dans une carte, puis la page de création de la forge s'ouvre, remplie. C'est lui qui clique « Créer », avec sa session :
// Mia n'a pas besoin d'un jeton qui écrit (GitLab reste en lecture seule), et relecteurs ou étiquettes se choisissent sur place.
import { captureNames } from './codecapture.js';
import { gitlabRoot, mergeTemplates, openMergeRequest } from './gitlab.js';

/** Captures d'écran de ce dépôt faites dans la conversation. */
const shots = (ctx, r) => (ctx.code.captures?.() || []).filter((p) => p.repo === r.name);
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
const URL_MAX = 7000; // au-delà, les serveurs web refusent souvent l'adresse

/** Forge, page web et projet d'après l'adresse du dépôt ; null si elle n'est ni GitHub ni GitLab. `gitlab` : adresse réglée dans Mia. */
export function forgeOf(url, { gitlab = '', hint = '' } = {}) {
  const m = /^(?:https?:\/\/(?:[^/@]*@)?([^/]+)|ssh:\/\/(?:[^/@]*@)?([^/:]+)(?::\d+)?|[\w.-]+@([\w.-]+):)\/?(.+?)(?:\.git)?\/*$/.exec(String(url || '').trim());
  if (!m) return null;
  const host = (m[1] || m[2] || m[3]).toLowerCase(); let project = m[4];
  let base; try { base = gitlab ? new URL(gitlab) : null; } catch { base = null; }
  const family = (h) => h.replace(/:\d+$/, '').split('.').slice(-2).join('.');
  // Le serveur ssh porte parfois un autre nom que le site (ssh.gitlab.exemple.fr) : même domaine que l'adresse réglée, c'est elle qui vaut.
  if (base && (host === base.host || (!/^https?:/.test(url) && family(host) === family(base.host)))) {
    const sub = base.pathname.replace(/^\/|\/$/g, ''); if (sub && project.startsWith(`${sub}/`)) project = project.slice(sub.length + 1);
    return { kind: 'gitlab', root: gitlab.replace(/\/+$/, ''), project, known: true };
  }
  if (/(^|\.)github\./.test(host)) return { kind: 'github', root: `https://${host}`, project };
  if (/gitlab/.test(host) || hint === 'gitlab') return { kind: 'gitlab', root: `https://${host}`, project };
  return null;
}

/** Page de création, remplie. */
export function newMrUrl({ kind, root, project }, { source, target, title, description, owner = '' }) {
  const path = project.split('/').map(encodeURIComponent).join('/');
  const ref = (b) => b.split('/').map(encodeURIComponent).join('/');
  if (kind === 'github') return `${root}/${path}/compare/${ref(target)}...${owner ? `${encodeURIComponent(owner)}:` : ''}${ref(source)}?${new URLSearchParams({ quick_pull: '1', title, ...(description ? { body: description } : {}) })}`;
  return `${root}/${path}/-/merge_requests/new?${new URLSearchParams({ 'merge_request[source_branch]': source, 'merge_request[target_branch]': target, 'merge_request[title]': title, ...(description ? { 'merge_request[description]': description } : {}) })}`;
}

const headings = (md) => String(md).replace(/<!--[\s\S]*?-->/g, '').replace(/```[\s\S]*?```/g, '').split('\n').filter((l) => /^#{1,6}\s+\S/.test(l)).filter((l) => !/[[{<]|XXX/.test(l)) // « ## [CLÉ] Titre » : à remplacer, pas à recopier
  .map((l) => l.replace(/^#+\s+/, '').replace(/[\s:*_#]+$/g, '').replace(/^[*_]+/, '').trim());
const flat = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Titres de section du modèle absents de la description. */
export const missingSections = (template, description) => { const there = new Set(headings(description).map(flat)); return headings(template).filter((h) => !there.has(flat(h))); };

/** `tie` : { repoOf(a, ctx), host(req, { signal }), GRANT } de lib/code.js. */
export const mrTools = (fn, { repoOf, host, GRANT }) => {
  const repo = { type: 'string', description: 'Nom du dépôt ouvert (facultatif s’il n’y en a qu’un)' };
  /** Ce qu'il faut pour la rédiger : branche, cible, commits, modèles du dépôt puis ceux de GitLab (groupe, projet). */
  const plan = async (a, ctx) => {
    const r = await repoOf(a, ctx); const p = await host({ op: 'mrPlan', dir: r.dir, target: a.target }, { signal: ctx.signal });
    const on = ctx.settings.services?.gitlab?.enabled; const forge = forgeOf(p.url, { gitlab: on ? gitlabRoot(ctx.settings) : '', hint: p.hint });
    if (!forge) throw new Error(`Mia ne sait ouvrir une merge request que sur GitLab et GitHub (${p.url}). Rédige le texte dans le chat, l'utilisateur la créera.`);
    // Branche envoyée sur un fork : la pull request part de lui (GitHub seulement).
    const from = p.fork ? forgeOf(p.fork) : null; if (p.fork && (forge.kind !== 'github' || from?.kind !== 'github')) throw new Error('la branche est sur un autre dépôt distant : l’utilisateur doit créer la merge request lui-même.');
    const owner = from ? from.project.split('/')[0] : '';
    const seen = new Set(p.templates.map((t) => t.name.toLowerCase()));
    const more = forge.known ? await mergeTemplates(ctx.settings, forge.project).catch(() => []) : [];
    const templates = [...p.templates, ...more.filter((t) => !seen.has(t.name.toLowerCase()))];
    const open = forge.known ? await openMergeRequest(ctx.settings, forge.project, p.branch).catch(() => null) : null;
    return { r, p, forge, templates, open, owner };
  };
  const chosen = (a, templates) => {
    if (!templates.length) return null;
    const t = a.template ? templates.find((x) => x.name.toLowerCase() === String(a.template).toLowerCase()) : templates.length === 1 ? templates[0] : templates.find((x) => /^(default|défaut)$/i.test(x.name));
    if (!t) throw new Error(`précise template parmi : ${templates.map((x) => x.name).join(', ')}.`);
    return t;
  };
  return {
    code_mr_prepare: {
      def: fn('code_mr_prepare', "Avant de rédiger une merge request (ou pull request) : donne la branche cible, les commits et fichiers qu'elle contiendra, les modèles de description de l'équipe, et dit si elle existe déjà.", { repo, target: { type: 'string', description: 'Branche cible, si ce n’est pas la principale' } }, []),
      max: 45000,
      label: () => 'Préparation de la merge request',
      run: async (a, ctx) => {
        const { r, p, templates, open } = await plan(a, ctx);
        return [
          open ? `Une merge request est DÉJÀ ouverte pour cette branche : ${open.title} (${open.url}). N'en propose pas une autre.` : '',
          `« ${p.branch} » → « ${p.target} » ; ${p.commits.length}${p.more ? '+' : ''} commit(s) :\n${p.commits.join('\n')}`, `Fichiers :\n${p.stat}`,
          templates.length ? `Modèles de l'équipe :\n${templates.map((t) => `<modele nom="${t.name}">\n${t.text}\n</modele>`).join('\n')}\n\nSuis celui qui correspond au travail : toutes ses sections, dans l'ordre, titres recopiés tels quels, consignes entre <!-- --> remplacées par le contenu demandé, lignes de commande (/label, /assign…) gardées. Ne coche une case que si c'est fait et vu ici ; laisse les autres vides et dis lesquelles à l'utilisateur. Une section sans objet le dit en un mot. N'invente rien : demande ce qui manque.`
            : "Aucun modèle trouvé dans le dépôt ni sur GitLab : fais court (pourquoi, ce qui change, comment vérifier).",
          shots(ctx, r).length ? `Captures de l'écran faites dans cette conversation : ${captureNames(shots(ctx, r))}. À la section du modèle prévue pour elles (captures, démo, tests…), ou à la fin s'il n'y en a pas, mets pour chacune une ligne « _À glisser ici : nom du fichier_ » : l'utilisateur la remplacera par le fichier, tu ne peux pas le joindre.` : '',
          p.pushed ? '' : 'Les derniers commits ne sont pas encore envoyés : code_push d’abord.',
        ].filter(Boolean).join('\n\n');
      },
    },
    code_merge_request: {
      def: fn('code_merge_request', "Propose une merge request (ou pull request) : l'utilisateur relit et corrige titre, cible et description, puis la page de création s'ouvre, remplie ; c'est lui qui la crée. Appelle d'abord code_mr_prepare, et envoie la branche (code_push).", {
        repo, title: { type: 'string', description: 'Titre, dans la forme de l’équipe (clé du ticket si c’est l’usage) ; « Draft: » devant si ce n’est pas fini' }, description: { type: 'string', description: 'Description en Markdown, selon le modèle' },
        template: { type: 'string', description: 'Nom du modèle suivi, s’il y en a plusieurs' }, target: { type: 'string', description: 'Branche cible, si ce n’est pas la principale' } }, ['title', 'description']),
      label: (a) => `Merge request : ${clip(a.title, 80)}`,
      check: async (a, ctx) => {
        if (!String(a.title || '').trim() || !String(a.description || '').trim()) throw new Error('titre et description obligatoires.');
        const { p, templates, open } = await plan(a, ctx);
        if (open) throw new Error(`une merge request est déjà ouverte pour cette branche : ${open.url}`);
        if (!p.pushed) throw new Error('la branche n’est pas à jour sur le dépôt distant : propose d’abord l’envoi (code_push).');
        const t = chosen(a, templates); const missing = t ? missingSections(t.text, a.description) : [];
        if (missing.length) throw new Error(`la description ne suit pas le modèle « ${t.name} » : il manque ${missing.map((h) => `« ${h} »`).join(', ')}. Garde toutes ses sections, titres recopiés tels quels.`);
      },
      confirm: async (a, ctx) => {
        const { r, p, forge, templates, owner } = await plan(a, ctx); const t = chosen(a, templates);
        return { title: `${forge.kind === 'github' ? 'Pull request' : 'Merge request'} de « ${p.branch} »`, action: 'Ouvrir la page remplie',
          note: `${t ? `Selon le modèle « ${t.name} ». ` : ''}Rien n’est encore créé : la page de ${forge.kind === 'github' ? 'GitHub' : 'GitLab'} s’ouvre remplie, vous y choisissez les relecteurs et cliquez « Créer ».${shots(ctx, r).length ? ` À y glisser vous-même : ${captureNames(shots(ctx, r))}.` : ''}`,
          refused: "L'utilisateur n'a pas voulu de cette merge request. Demande-lui ce qu'il veut changer.",
          fields: [{ key: 'title', label: 'Titre' }, { key: 'target', label: 'Vers la branche' }, { key: 'description', label: 'Description', long: true, rows: 14 }], defaults: { target: p.target }, pin: { [GRANT]: { r, p, forge, owner } } };
      },
      run: async (a, ctx) => {
        const g = a[GRANT]; if (!g) throw new Error("non validé par l'utilisateur.");
        const title = String(a.title || '').trim(); const target = String(a.target || '').trim() || g.p.target; const description = String(a.description || '').trim();
        if (!title) throw new Error('titre vide.');
        const full = newMrUrl(g.forge, { source: g.p.branch, target, title, description, owner: g.owner }); const tooLong = full.length > URL_MAX;
        const copied = await ctx.code.openPage(tooLong ? newMrUrl(g.forge, { source: g.p.branch, target, title, owner: g.owner }) : full, tooLong ? description : '');
        ctx.code.record({ id: crypto.randomUUID().slice(0, 8), kind: 'run', repo: g.r.name, title: `Merge request : ${clip(title, 120)}`, status: 'done', label: 'page ouverte', text: `${g.p.branch} → ${target}\n\n${description}`.slice(0, 8000) });
        return `Page de création ouverte et remplie (${g.p.branch} → ${target}).${tooLong ? ` La description est trop longue pour y être mise d'avance : ${copied ? 'elle est dans le presse-papiers, dis à l’utilisateur de la coller' : 'elle est sous ta réponse, à copier'}.` : ''}${shots(ctx, g.r).length ? ` Rappelle-lui de glisser dans la description : ${captureNames(shots(ctx, g.r))} (bouton « Ouvrir le dossier » sous la capture).` : ''} Tu ne sais pas s'il l'a créée : ne dis pas que c'est fait.`;
      },
    },
  };
};
