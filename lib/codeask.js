// Développer avec Mia, demandes d'outils : quand un outil lui manque vraiment, Mia le demande à l'utilisateur et rédige un prompt à passer à
// l'agent qui la développe. Elle ne code pas l'outil elle-même (développer Mia et s'en servir sont séparés, choix de l'utilisateur), sauf si
// « Mia s'améliore elle-même » est activé et que l'utilisateur clique « Développer ici » ou le lui demande.
// La demande ne bloque rien : elle s'affiche sous la réponse, dans `msg.code` ({ kind: 'ask', id, title, need, prompt, warn, status }), et se
// synchronise avec la conversation. La liste des demandes se relit dans les conversations : pas de stockage à part.
import { privacyFindings } from './catalogdata.js';
import { getConversations } from './storage.js';

const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
const flat = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Noms de travail retirés du prompt : il sert à un dépôt public. Dépôts ouverts (nom, dossier, adresse), services réglés, noms de
 * l'utilisateur et de son dossier. Le modèle a déjà consigne de rester général ; ceci rattrape ce qu'on sait reconnaître.
 */
export function scrub(text, { repos = [], settings = {} } = {}) {
  const swaps = [];
  const host = (u) => { try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : `https://${u}`).host; } catch { return ''; } };
  for (const r of repos) {
    swaps.push([r.url, '[adresse du dépôt]'], [r.dir, '[dossier du dépôt]']);
    const m = /^(?:https?:\/\/|ssh:\/\/)?(?:[^@/]*@)?([^/:]+)(?::\d+)?[:/](.+?)(?:\.git)?$/.exec(r.url || ''); if (m) { swaps.push([m[2], '[dépôt]']); if (!/^(github|gitlab)\.com$/.test(m[1])) swaps.push([m[1], '[forge]']); }
    for (const n of [r.name, r.dir?.split(/[\\/]/).pop()]) if (n && n.length > 3 && !/^(android|mobile|backend|frontend|server|client|core|main|test|demo|sample)$/i.test(n)) swaps.push([n, '[dépôt]']);
  }
  const s = settings.services || {}; for (const u of [s.jira?.baseUrl, s.confluence?.baseUrl, s.gitlab?.baseUrl, s.datadog?.site]) if (u) swaps.push([u.replace(/\/+$/, ''), '[service interne]'], [host(u), '[service interne]']);
  for (const p of String(s.gitlab?.projects || '').split(/[\n,;]/)) if (p.trim().length > 3) swaps.push([p.trim(), '[projet]']);
  if (settings.userName?.trim().length > 2) swaps.push([settings.userName.trim(), '[utilisateur]']);
  let out = String(text ?? '').replace(/(\/Users\/|\/home\/|[A-Z]:\\Users\\)[^/\\\s]+/g, '$1…');
  for (const [from, to] of swaps.filter(([f]) => f).sort((a, b) => b[0].length - a[0].length)) out = out.replace(new RegExp(`(?<![\\p{L}\\d])${escape(from)}(?![\\p{L}\\d])`, 'giu'), to);
  return out;
}

/** Prompt prêt à passer à l'agent de développement. */
export function askPrompt(a, { version = '', tools = [] } = {}) {
  return [
    `# Demande d'outil pour Mia : ${clip(a.title, 120)}`,
    "Demande rédigée par Mia (extension Chrome, dépôt ghostwan/Mia) pendant une session de développement, et transmise par son utilisateur. Lis d'abord CLAUDE.md, puis « Développer avec Mia » dans PASSATION.md.",
    `## Ce qui manque\n${a.need.trim()}`, `## La situation\n${a.situation.trim()}`, a.workaround?.trim() ? `## Ce que Mia fait à défaut\n${a.workaround.trim()}` : '',
    `## Ce que l'outil devrait faire\n${a.proposal.trim()}`,
    a.check?.trim() ? `## Comment vérifier\n${a.check.trim()}` : '',
    `## À respecter\n- Vérifie d'abord que rien n'existe déjà${tools.length ? ` ; outils de code actuels : ${tools.join(', ')}` : ''}. Étendre un outil vaut mieux qu'en ajouter un : chacun coûte du texte à chaque requête.\n- Ce qui écrit, lance ou sort de l'ordinateur passe par une carte de validation.\n- La proposition ci-dessus vient de Mia, qui ne connaît pas son propre code : discute-la, et propose plus simple si c'est possible.`,
    version ? `Version de Mia : ${version}.` : '',
  ].filter(Boolean).join('\n\n');
}

const STATE = { building: 'confiée à Mia', asked: 'à transmettre', copied: 'prompt copié', dropped: 'écartée' };
export const askStatus = (p) => STATE[p.status] || STATE.asked;
/** Message envoyé par « Développer ici ». */
export const buildRequest = (p) => `Développe toi-même cet outil dans ton dépôt, selon cette demande. Dis-moi d'abord en quelques lignes ce que tu comptes faire.\n\n${p.prompt}`;
/** Demandes faites dans toutes les conversations de cet ordinateur, la plus récente d'abord. */
export const pastAsks = (convs) => convs.flatMap((c) => (c.messages || []).flatMap((m) => (m.code || []).filter((p) => p.kind === 'ask').map((p) => ({ ...p, conv: c.title || '' })))).sort((a, b) => (b.at || 0) - (a.at || 0));
/** Demande déjà faite sur le même sujet : même titre, ou l'essentiel des mots en commun. */
export function sameAsk(title, asks) {
  const words = (s) => new Set(flat(s).split(' ').filter((w) => w.length > 3)); const a = words(title);
  return asks.find((p) => { if (flat(p.title) === flat(title)) return true; const b = words(p.title); const both = [...a].filter((w) => b.has(w)).length; return a.size > 1 && b.size > 1 && both / Math.min(a.size, b.size) >= 0.75; }) || null;
}

export const askTools = (fn, { names }) => ({
  code_ask_tool: {
    def: fn('code_ask_tool', "Demande à l'utilisateur un outil qui te manque pour déboguer ou développer avec lui. Tu ne le développes pas de toi-même : Mia en fait un prompt qu'il passera à l'agent qui la développe. Seulement si le manque t'a vraiment arrêté ou obligé à un détour, là, dans cette conversation, et qu'aucun de tes outils ni réglage ne convient ; pas pour un confort imaginé. Ce texte ira dans un projet public : reste général, sans nom d'entreprise, de personne, de projet, de ticket ni extrait de leur code. Continue ensuite ton travail avec ce que tu as.", {
      title: { type: 'string', description: 'L’outil, en quelques mots (« Voir l’écran de l’appareil »)' }, need: { type: 'string', description: 'Ce que tu n’as pas pu faire' }, situation: { type: 'string', description: 'Ce que vous faisiez, en général, et ce que tu as essayé' },
      proposal: { type: 'string', description: 'Ce que l’outil recevrait, ferait et rendrait ; ce qui serait à valider par l’utilisateur' }, workaround: { type: 'string', description: 'Ton détour actuel, et son défaut' }, check: { type: 'string', description: 'Un cas concret qui montrerait que l’outil marche' } }, ['title', 'need', 'situation', 'proposal']),
    label: (a) => `Demande d’outil : ${clip(a.title, 80)}`,
    check: (a) => { for (const k of ['title', 'need', 'situation', 'proposal']) if (!String(a[k] || '').trim()) throw new Error(`${k} manque.`); },
    run: async (a, ctx) => {
      const past = [...(ctx.code.asked?.() || []), ...pastAsks(await getConversations())]; const same = sameAsk(a.title, past);
      if (same) return `Déjà demandé : « ${same.title} » (${askStatus(same)}). ${same.status === 'dropped' ? 'L’utilisateur n’en veut pas : n’y reviens pas.' : 'Inutile de le redemander ; rappelle-le-lui en une phrase si ça te bloque encore.'}`;
      const repos = await ctx.code.list(); const clean = (t) => scrub(t, { repos, settings: ctx.settings });
      const fields = Object.fromEntries(Object.entries(a).filter(([, v]) => typeof v === 'string').map(([k, v]) => [k, clean(v).slice(0, 4000)]));
      const prompt = askPrompt(fields, { version: globalThis.chrome?.runtime?.getManifest?.().version || '', tools: names() });
      const warn = privacyFindings(prompt).map((f) => f.text).join(' ');
      ctx.code.record({ id: crypto.randomUUID().slice(0, 8), kind: 'ask', at: Date.now(), title: clip(fields.title, 120), need: clip(fields.need, 600), prompt, status: 'asked', ...(warn ? { warn } : {}) });
      return "Demande affichée sous ta réponse, avec son prompt à copier. Dis en une phrase ce qui te manque, sans recopier le prompt, puis continue avec ce que tu as. " + (ctx.code.self ? "Tu peux lui proposer de le développer toi-même (bouton « Développer ici », ou s'il te le demande) ; ne commence pas sans son accord." : "N'essaie pas de développer l'outil.");
    },
  },
  code_tool_requests: {
    def: fn('code_tool_requests', "Relit les outils que tu as déjà demandés à l'utilisateur, avec leur prompt. Quand il demande ses demandes d'outils, ou un de leurs prompts : donne alors le prompt tel quel dans un bloc de code.", {}, []),
    max: 30000,
    label: () => 'Demandes d’outils',
    run: async (a, ctx) => { const seen = new Set(); const list = [...(ctx.code.asked?.() || []), ...pastAsks(await getConversations())].filter((p) => !seen.has(p.id) && seen.add(p.id)); return list.length ? list.slice(0, 15).map((p) => `- « ${p.title} », ${new Date(p.at).toLocaleDateString('fr-FR')}, ${askStatus(p)}${p.conv ? ` (conversation « ${p.conv} »)` : ''}${p.status === 'dropped' ? '' : `\n<prompt>\n${p.prompt}\n</prompt>`}`).join('\n') : 'Aucune demande d’outil.'; },
  },
});
