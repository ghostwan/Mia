// Proposer un accès manquant (expérimental, experimental.proposeAccess) : quand il manque à Mia un site ou un outil pour
// finir ce qu'on lui demande, elle le propose dans le chat au lieu de s'arrêter. Une carte dit quoi et pourquoi ; rien
// n'est ouvert ni activé sans accord.
// - propose_access : un site, avec la session de l'utilisateur, pour cette conversation seulement. L'accord ouvre aussi les
//   actions dans la page (lib/pageactions.js) sur ce site quand « Agir dans les pages » est décochée ; chaque clic reste validé.
// - propose_tool : une fonction de Mia désactivée (activée sur place), un service à régler ou un connecteur MCP à installer.
// Les accords vivent dans le panneau (pastille retirable, en mémoire) : getToolkit reçoit `access` = { has(hôte), grant(hôte) }.
import { getTabContext } from './context.js';
import { pageActionTools, waitLoaded, targetTab } from './pageactions.js';
import { missingConnectors, mcpPage } from './mcpsuggest.js';
import { saveSettings, feature, serviceOn, cliConnector } from './storage.js';

const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** Adresse web proposée par le modèle, complétée de https:// ; null si ce n'est pas un site (ou si elle porte un identifiant). */
export function siteUrl(raw) {
  const s = String(raw || '').trim();
  if (!s || /\s/.test(s)) return null;
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(s) ? s : `https://${s}`);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
    return u.hostname.includes('.') || u.hostname === 'localhost' ? u : null;
  } catch { return null; }
}
/** Nom de site qui porte l'accord : exact, à « www. » près (les sous-domaines demandent le leur). */
export const siteHost = (url) => { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };

/** Fonctions de Mia activables sur place : `on` = déjà active, `patch` = réglage posé après accord. */
const FUNCTIONS = [
  { id: 'recherche_web', label: 'Recherche web', gives: 'chercher sur le web et lire des pages publiques', on: (s) => s.webSearch !== false, patch: { webSearch: true } },
  { id: 'todo', label: 'To-do list', gives: 'tenir votre liste de tâches', on: (s) => feature(s, 'todo'), patch: { features: { todo: true } } },
  { id: 'surveillance', label: 'Surveiller des pages', gives: 'vous prévenir quand une page change', on: (s) => !!s.experimental?.watch, patch: { experimental: { watch: true } } },
  { id: 'routines', label: 'Routines planifiées', gives: 'exécuter une demande à heure fixe', on: (s) => !!s.experimental?.routines, patch: { experimental: { routines: true } } },
  { id: 'salles', label: 'Salles de réunion dans Outlook', gives: 'trouver les salles libres pour vos réunions et les y ajouter', on: (s) => !!s.experimental?.rooms && !!s.services?.m365?.enabled, patch: { experimental: { rooms: true }, services: { m365: { enabled: true } } } },
];
/** Services de travail à régler (adresse, clés) : l'accord ouvre leurs réglages. `mcp` : connecteur qui rend le même service. */
const SERVICES = [
  { id: 'jira', label: 'Jira', mcp: 'atlassian' }, { id: 'confluence', label: 'Confluence', mcp: 'atlassian' }, { id: 'gitlab', label: 'GitLab', mcp: 'gitlab' },
  { id: 'bigquery', label: 'BigQuery' }, { id: 'datadog', label: 'Datadog' }, { id: 'm365', label: 'Microsoft 365 (Outlook, Teams)', mcp: 'workiq' },
];

/** Ce que Mia peut proposer : seulement ce qui manque vraiment. */
export function missingTools(settings) {
  // Liste des connecteurs inconnue : cliConnector les suppose présents, on ne masque alors aucun service.
  const viaMcp = (name) => !!name && Array.isArray(settings.mcpSeen) && cliConnector(settings, name);
  return [
    ...FUNCTIONS.filter((f) => !f.on(settings)).map((f) => ({ ...f, kind: 'fonction' })),
    ...SERVICES.filter((s) => !serviceOn(settings, s.id) && !viaMcp(s.mcp)).map((s) => ({ ...s, kind: 'service' })),
    // Work IQ coupé par l'utilisateur dans les réglages : on ne le lui repropose pas.
    ...missingConnectors(settings).filter((c) => !(c.id === 'workiq' && settings.copilotCli?.workiqOff)).map((c) => ({ id: `mcp_${c.id}`, label: c.label, kind: 'connecteur', page: mcpPage(c) })),
  ];
}

/** La page demande-t-elle de se connecter ? (injectée : champ de mot de passe visible) */
function asksLogin() {
  return [...document.querySelectorAll('input[type=password]')].some((e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1; });
}
const LOGIN_URL = /\/(login|log-in|signin|sign-in|sso|connexion|authentification|oauth2?|authorize)(\/|\?|$)|^https:\/\/(accounts\.google\.com|login\.(microsoftonline|live)\.com)\//i;

const WHY = { type: 'string', description: "Pourquoi cet accès aide à répondre, en une phrase simple adressée à l'utilisateur" };
const REFUSED = "Refusé par l'utilisateur. Ne repropose pas cet accès ; continue avec ce que tu as et dis en une phrase ce qui manque.";

/** Outils proposés quand l'option est cochée, dans le chat seulement (`access` fourni par le panneau). */
export function accessTools(fn, settings, access) {
  const tools = {
    propose_access: {
      def: fn('propose_access', "Propose à l'utilisateur d'accéder à un site qui n'est pas connecté, avec sa session du navigateur, quand il faut ce site pour faire ce qu'il demande (compte, commande, réservation, outil interne…). Il voit le site et la raison, puis accepte ou refuse. Accepté : la page s'ouvre dans un onglet en arrière-plan et tu reçois son texte ; tu peux ensuite y chercher et y agir. Inutile pour une page publique (web_read) ou un onglet déjà ouvert (read_tab).", {
        url: { type: 'string', description: 'Adresse https:// de la page la plus utile du site, sans donnée personnelle ni confidentielle dedans' },
        reason: WHY,
      }, ['url', 'reason']),
      label: (a) => `Accès à ${siteHost(siteUrl(a.url)) || clip(a.url, 50)}`,
      check: (a) => {
        if (!siteUrl(a.url)) throw new Error('adresse de site invalide (https://… attendu).');
        if (!String(a.reason || '').trim()) throw new Error("donne la raison (reason), l'utilisateur la lit avant d'accepter.");
      },
      confirm: (a) => {
        const u = siteUrl(a.url);
        const host = siteHost(u);
        if (access.has(host)) return undefined;
        return {
          title: `Laisser Mia accéder à ${host} ?`,
          heading: 'Mia propose un accès',
          action: 'Autoriser',
          why: clip(a.reason, 300),
          cancel: 'Refuser',
          refused: REFUSED,
          note: 'Pour cette conversation. Mia ouvre le site dans un onglet, avec votre session : elle peut le lire et y remplir des champs ; chaque clic vous est soumis. Ce qu’elle lit est envoyé au modèle.',
          fields: [
            { key: 'url', label: 'Adresse', show: () => u.href },
          ],
        };
      },
      max: 24000,
      run: async (a) => {
        const u = siteUrl(a.url);
        const host = siteHost(u);
        access.grant(host);
        // Même adresse déjà ouverte : on la lit telle quelle, sans recharger la page de l'utilisateur.
        let tab = (await chrome.tabs.query({})).find((t) => t.url?.split('#')[0] === u.href.split('#')[0]) || await chrome.tabs.create({ url: u.href, active: false });
        await waitLoaded(tab.id);
        tab = await chrome.tabs.get(tab.id).catch(() => null);
        if (!tab) return "Erreur : l'onglet a été fermé pendant le chargement.";
        const [{ result: password } = {}] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: asksLogin }).catch(() => []);
        if (password || LOGIN_URL.test(tab.url || '')) {
          await chrome.tabs.update(tab.id, { active: true }).catch(() => {});
          return `Accès accordé, mais ${host} demande de se connecter. L'onglet ${tab.id} est affiché : demande à l'utilisateur de s'y connecter lui-même puis de te le dire, et arrête-toi là. Ensuite, lis l'onglet ${tab.id} avec read_tab.`;
        }
        const c = await getTabContext(tab, 15000).catch((e) => ({ error: e.message }));
        const moved = siteHost(tab.url) !== host ? `\nLe site a redirigé vers ${siteHost(tab.url)}, qui n'est pas couvert par cet accord : pour y agir, propose cet accès.` : '';
        return `Accès accordé à ${host} pour cette conversation. Onglet ${tab.id}, en arrière-plan.${moved}\nPour la suite : read_tab, tab_search (recherche du site), navigate_tab avec cet onglet, page_elements puis page_fill / page_click pour y agir.\n\n${c.error ? `Page illisible : ${c.error}` : `Page « ${c.title} » (${c.url}) :\n${c.text || '(vide)'}`}`;
      },
    },
  };
  const missing = missingTools(settings);
  if (missing.length) {
    const find = (id) => missing.find((t) => t.id === id);
    tools.propose_tool = {
      def: fn('propose_tool', `Propose à l'utilisateur un outil que tu n'as pas et qui rendrait sa demande possible ou bien plus simple. Il accepte ou refuse. Fonction : activée sur place. Service : ses réglages s'ouvrent. Connecteur MCP : sa page s'ouvre, à installer par l'utilisateur. Disponibles : ${missing.map((t) => `${t.id} (${t.kind} ${t.label}${t.gives ? ` : ${t.gives}` : ''})`).join(' ; ')}.`, {
        tool: { type: 'string', enum: missing.map((t) => t.id), description: "Identifiant de l'outil" },
        reason: WHY,
      }, ['tool', 'reason']),
      label: (a) => `Outil proposé : ${find(a.tool)?.label || clip(a.tool, 40)}`,
      check: (a) => {
        if (!find(a.tool)) throw new Error(`outil inconnu ou déjà actif. Disponibles : ${missing.map((t) => t.id).join(', ')}.`);
        if (!String(a.reason || '').trim()) throw new Error("donne la raison (reason), l'utilisateur la lit avant d'accepter.");
      },
      confirm: (a) => {
        const t = find(a.tool);
        return {
          title: t.patch ? `Activer « ${t.label} » ?` : `Connecter ${t.label} ?`,
          heading: 'Mia propose un outil',
          action: t.patch ? 'Activer' : t.page ? 'Voir le connecteur' : 'Ouvrir les réglages',
          why: clip(a.reason, 300),
          cancel: 'Refuser',
          refused: REFUSED,
          note: t.patch ? 'La fonction reste active ensuite ; elle se désactive à tout moment dans les réglages.'
            : t.page ? 'La page du connecteur s’ouvre : c’est vous qui l’installez dans votre agent local.' : 'Les réglages de Mia s’ouvrent : c’est vous qui activez le service et renseignez son accès.',
          fields: [],
        };
      },
      run: async (a) => {
        const t = find(a.tool);
        if (t.patch) {
          await saveSettings(t.patch);
          return `« ${t.label} » est activé. Ses outils n'arrivent qu'au prochain message : termine ta réponse en invitant l'utilisateur à écrire « continue ».`;
        }
        await chrome.tabs.create({ url: t.page || chrome.runtime.getURL('options/options.html#services') });
        return `${t.page ? `Page du connecteur ${t.label} ouverte` : `Réglages ouverts pour ${t.label}`} : l'outil n'est pas encore utilisable. Dis à l'utilisateur en une phrase ce qu'il lui reste à faire, et qu'il t'écrive « continue » ensuite. Si un accès au site suffit en attendant, propose-le (propose_access).`;
      },
    };
  }
  // « Agir dans les pages » décochée : ses outils existent, mais seulement sur un site accordé.
  if (!settings.experimental?.pageActions) {
    const granted = async (a) => {
      const host = siteHost((await targetTab(a)).url);
      if (!access.has(host)) throw new Error(`pas d'accord pour agir sur ${host || 'cette page'} : propose-le d'abord avec propose_access.`);
    };
    for (const [name, t] of Object.entries(pageActionTools(fn))) {
      // Vérifié avant la carte, puis de nouveau à l'exécution : l'accord a pu être retiré, ou l'onglet changer de site.
      tools[name] = { ...t, check: granted, run: async (a, ctx) => { await granted(a); return t.run(a, ctx); } };
    }
  }
  return tools;
}
