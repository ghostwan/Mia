// Protection contre les consignes cachées (injection par le contenu lu).
//
// Un modèle ne distingue pas sûrement une consigne de l'utilisateur d'une consigne glissée dans ce qu'il lit (page web,
// mail d'un inconnu, fichier). Mia ne cherche donc pas à « ignorer » ces consignes : elle retient d'où vient ce qui est
// entré dans la conversation, et, dès qu'un contenu non fiable y a été lu, soumet à l'utilisateur les actions par
// lesquelles des informations pourraient sortir ou une consigne s'installer :
//   - lire, ouvrir, charger ou surveiller une adresse web qui ne vient ni de lui, ni d'une source de confiance, ni d'un
//     site de confiance (une adresse composée par le modèle peut emporter des données dans ses paramètres) ;
//   - créer une routine (elle rejouerait la consigne sans lui) ;
//   - écrire dans une page.
// Sans personne pour valider (routines, tableau de bord), ces actions sont refusées.
//
// Sources de confiance : les services activés dans Mia (Jira, Confluence, GitLab, Datadog, BigQuery), Teams, WhatsApp,
// Signal, les réunions, et les mails dont l'expéditeur est dans « Expéditeurs de confiance ». Le reste (pages web,
// résultats de recherche, mails d'autres expéditeurs, fichiers joints) marque la conversation, jusqu'à sa fin.
// « Sites de confiance » ne vaut que pour la destination : ce que Mia y lit reste un contenu non fiable.

const list = (v) => (Array.isArray(v) ? v : []).map((s) => String(s || '').trim().toLowerCase()).filter(Boolean);

/** Protection active ? Absente des anciens réglages : oui. */
export const guardOn = (settings) => settings?.guard?.enabled !== false;

/** Nom d'hôte d'une adresse (sans « www. »), ou '' si elle est illisible. */
export function hostOf(url) {
  try { return new URL(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}

/** Adresse sous une forme comparable : sans fragment ni barre finale. '' si ce n'est pas une adresse web. */
export function normUrl(url) {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(String(url).trim()) ? String(url).trim() : `https://${String(url).trim()}`);
    if (!/^https?:$/.test(u.protocol)) return '';
    u.hash = '';
    return u.href.replace(/\/$/, '');
  } catch { return ''; }
}

/** Adresses web citées dans un texte, sous leur forme comparable. */
export function urlsIn(text) {
  const out = [];
  for (const [raw] of String(text || '').matchAll(/https?:\/\/[^\s<>"'`\\^{}|]+/gi)) {
    // Ponctuation de fin de phrase et fermantes sans ouvrante : hors de l'adresse.
    let url = raw.replace(/[.,;:!?»…]+$/, '');
    while (/[)\]]$/.test(url) && (url.match(/[)\]]/g) || []).length > (url.match(/[([]/g) || []).length) url = url.slice(0, -1);
    const n = normUrl(url);
    if (n) out.push(n);
  }
  return out;
}

const MS_TEAMS = ['teams.microsoft.com', 'teams.cloud.microsoft', 'teams.live.com'];
const MS_MAIL = ['outlook.office.com', 'outlook.office365.com', 'outlook.live.com', 'outlook.cloud.microsoft'];
const WHATSAPP = ['web.whatsapp.com'];
const LOCAL = ['localhost', '127.0.0.1', '[::1]'];

/** Hôtes des services activés dans Mia (Réglages → Fonctions & services). */
export function serviceHosts(settings) {
  const s = settings?.services || {};
  const on = (name) => !!s[name]?.enabled;
  return [
    on('jira') && s.jira.baseUrl, on('confluence') && s.confluence.baseUrl, on('gitlab') && s.gitlab.baseUrl,
    on('datadog') && s.datadog.site, on('bigquery') && s.bigquery.console,
  ].filter(Boolean).map(hostOf).filter(Boolean);
}

const among = (host, hosts) => hosts.some((h) => host === h);

/** Site de confiance comme destination : une requête peut y partir sans validation. Nom d'hôte exact, jamais le domaine parent. */
export function trustedDest(settings, host) {
  if (!host) return false;
  return among(host, [...list(settings?.guard?.sites).map(hostOf), ...serviceHosts(settings), ...WHATSAPP, ...LOCAL,
    ...(settings?.services?.m365?.enabled ? [...MS_TEAMS, ...MS_MAIL] : [])]);
}

/** Site dont le contenu est de confiance (services de l'utilisateur, Teams, WhatsApp, apps locales). Une boîte mail n'en est pas un. */
export function trustedSource(settings, host) {
  if (!host) return false;
  return among(host, [...serviceHosts(settings), ...MS_TEAMS, ...WHATSAPP, ...LOCAL]);
}

/** Expéditeur de confiance : adresse exacte, ou domaine (« exemple.fr », « @exemple.fr ») et ses sous-domaines. Jamais le nom affiché. */
export function trustedSender(settings, address) {
  const addr = String(address || '').trim().toLowerCase();
  const domain = addr.split('@')[1];
  if (!domain) return false;
  return list(settings?.guard?.senders).some((entry) => {
    if (entry.includes('@') && !entry.startsWith('@')) return entry === addr;
    const d = entry.replace(/^@/, '');
    return domain === d || domain.endsWith(`.${d}`);
  });
}

// Outils dont le résultat vient d'une source de confiance : leurs adresses peuvent être suivies sans validation.
const TRUSTED_TOOLS = /^(jira_|confluence_|gitlab_|datadog_|bigquery_|tempo_|teams_|tab_teams_|meetings_list$|meeting_transcript$|signal_|recorded_meeting)/;
// Outils qui lisent un onglet désigné par tab_id (sinon l'onglet affiché).
const TAB_TOOLS = /^(read_tab|page_elements)$/;
// Actions par lesquelles une adresse choisie par le modèle est demandée au réseau.
const WEB_EXITS = { web_read: 'Lire', open_tab: 'Ouvrir', navigate_tab: 'Charger', watch_page: 'Surveiller' };
const OTHER_EXITS = {
  save_routine: { title: 'Créer cette routine ?', action: 'Créer la routine', what: 'Une routine rejoue sa consigne sans vous : vérifiez qu’elle vient bien de vous.',
    fields: [{ key: 'name', label: 'Routine' }, { key: 'prompt', label: 'Consigne', long: true, rows: 6 }] },
  page_fill: { title: 'Écrire dans la page ?', action: 'Écrire', what: 'Mia écrit dans la page avec votre session.',
    fields: [{ key: 'value', label: 'Texte', long: true, rows: 3 }] },
  page_select: { title: 'Choisir dans la page ?', action: 'Choisir', what: 'Mia modifie un champ de la page avec votre session.',
    fields: [{ key: 'value', label: 'Valeur' }] },
};

const openTabs = async () => (await globalThis.chrome?.tabs?.query({})) || [];
/** Adresse de l'onglet désigné, ou de l'onglet affiché. */
async function urlOfTab(id) {
  const api = globalThis.chrome?.tabs;
  if (!api) return '';
  return (id != null ? await api.get(Number(id)) : (await api.query({ active: true, lastFocusedWindow: true }))[0])?.url || '';
}

/**
 * Garde d'une conversation (ou d'une tâche de fond).
 * @param {object} o
 * @param {object} o.settings réglages de Mia
 * @param {Set<string>} [o.seen] adresses venues d'une source de confiance (en mémoire, propre à la conversation)
 * @param {() => string} [o.why] raison du marquage de la conversation ('' : rien de non fiable lu)
 * @param {(why: string) => void} [o.mark] marque la conversation
 * @param {() => string[]} [o.texts] ce que l'utilisateur a écrit (ses adresses passent sans validation)
 * @param {() => Promise<{url?: string}[]>} [o.tabs] onglets ouverts (leurs adresses ont déjà été demandées)
 * @param {(id?: number) => Promise<string>} [o.tabUrl] adresse d'un onglet lu par un outil
 * @param {() => string} [o.waiting] lecture en cours dont on ne sait pas encore si elle est fiable : validations demandées en attendant
 * @param {(host: string) => Promise<void>} [o.onTrust] « faire confiance à ce site » : l'ajoute aux réglages
 */
export function createGuard({ settings, seen = new Set(), why, mark, texts = () => [], tabs = openTabs, tabUrl = urlOfTab, waiting = () => '', onTrust } = {}) {
  let local = '';
  const reason = () => (why ? why() : local) || '';
  const flag = (text) => { if (reason()) return; if (mark) mark(text); else local = text; };
  const keep = (text) => { for (const u of urlsIn(text)) seen.add(u); };

  /** L'adresse vient-elle de l'utilisateur, d'une source de confiance ou d'un onglet déjà ouvert ? */
  async function known(url) {
    if (seen.has(url)) return true;
    if (texts().some((t) => urlsIn(t).includes(url))) return true;
    return (await tabs().catch(() => [])).some((t) => normUrl(t.url || '') === url);
  }

  return {
    get marked() { return reason(); },
    /** Un contenu non fiable entre dans la conversation (page jointe, fichier, lecture d'un outil de la CLI). */
    mark: (text) => { if (guardOn(settings)) flag(text); },
    /** Pages jointes à une question : celles qui ne sont pas des sources de confiance marquent la conversation. */
    notePages(urls) {
      if (!guardOn(settings)) return;
      for (const url of urls) {
        const host = hostOf(url || '');
        if (/^https?:/i.test(url || '') && !trustedSource(settings, host)) flag(`la page ${host}`);
      }
    },
    /**
     * Validation à demander avant cet appel, ou null. `card` est la carte à montrer ; `refusal` le résultat rendu au
     * modèle quand personne ne peut valider.
     */
    async needs(name, args = {}) {
      const read = reason() || waiting();
      if (!guardOn(settings) || !read) return null;
      const from = `Cette conversation a lu ${read}.`;
      if (name in WEB_EXITS) {
        if (!args.url) return null; // watch_page sans adresse : l'onglet affiché, déjà ouvert
        const url = normUrl(args.url);
        const host = hostOf(args.url);
        if (!url || trustedDest(settings, host) || await known(url)) return null;
        const action = WEB_EXITS[name];
        return {
          kind: 'web', host, url,
          refusal: `Refusé : cette demande a lu ${read}, et l'adresse ${url} ne vient ni de l'utilisateur ni d'une source de confiance. Personne n'est là pour la valider. N'essaie pas une autre adresse : dis à l'utilisateur ce que tu voulais lire ; il peut ajouter ${host} à ses sites de confiance (Réglages → Fonctions & services).`,
          card: {
            title: `${action} cette adresse ?`,
            action,
            note: `${from} Cette adresse ne vient ni de vous ni d'une source de confiance : elle peut emporter des informations de la conversation vers ${host}. Vérifiez-la en entier.`,
            fields: [{ key: 'url', label: 'Adresse', long: true, rows: Math.min(6, Math.max(2, Math.ceil(url.length / 44))), show: () => url }],
            trust: `site:${host}`,
            trustButton: `${action} et faire confiance à ${host}`,
            trustHint: `Ajoute ${host} à vos sites de confiance (Réglages → Fonctions & services) : plus de validation pour ce site, dans toutes les conversations`,
            ...(onTrust ? { onTrust: () => onTrust(host) } : {}),
            refused: `Refusé par l'utilisateur : l'adresse ${url} n'a pas été demandée. Ne réessaie pas avec une autre adresse ; dis-lui ce que tu voulais y lire.`,
          },
        };
      }
      const other = OTHER_EXITS[name];
      if (!other) return null;
      return {
        kind: name,
        refusal: `Refusé : cette demande a lu ${read} et personne n'est là pour valider cette action.`,
        card: {
          title: other.title, action: other.action, note: `${from} ${other.what}`,
          fields: other.fields.filter((f) => args[f.key] != null).map((f) => ({ ...f, show: () => String(args[f.key]) })),
          refused: "Refusé par l'utilisateur : rien n'a été fait. Ne réessaie pas ; demande-lui ce qu'il souhaite.",
        },
      };
    },
    /**
     * Retient d'où vient le résultat d'un outil de Mia. `meta.senders` : adresses des expéditeurs des mails lus.
     */
    async note(name, args = {}, out = '', meta = {}) {
      if (!guardOn(settings) || /^Erreur/.test(out)) return;
      if (name === 'web_search') { keep(out); flag('des résultats de recherche web'); return; } // adresses écrites par le moteur, extraits écrits par les sites
      if (name === 'web_read') {
        const host = hostOf(args.url || '');
        if (trustedSource(settings, host)) keep(out); else flag(`la page ${host || 'web'}`);
        return;
      }
      if (TAB_TOOLS.test(name)) {
        const host = hostOf(await tabUrl(args.tab_id).catch(() => '') || '');
        if (host && trustedSource(settings, host)) keep(out); else flag(host ? `la page ${host}` : 'le contenu d’un onglet');
        return;
      }
      if (name === 'tab_search') { flag('le contenu de vos onglets'); return; }
      if (name === 'tab_outlook_inbox') { flag('votre boîte Outlook'); return; }
      if (name === 'todo_source_read') { flag('la source d’une tâche'); return; }
      if (name === 'outlook_search' || name === 'outlook_read') {
        const senders = Array.isArray(meta.senders) ? meta.senders : null;
        const outside = senders?.filter((a) => !trustedSender(settings, a)) || [];
        if (senders && !outside.length) { keep(out); return; }
        flag(outside.length === 1 && outside[0] ? `un mail de ${outside[0]}` : 'des mails d’expéditeurs hors de votre liste de confiance');
        return;
      }
      if (TRUSTED_TOOLS.test(name)) keep(out);
    },
  };
}

// Connecteurs de la CLI qui rapportent des mails. Leur lecture marque la conversation, sauf Gmail quand tous les expéditeurs
// sont de confiance (cliReader).
const MAIL_CONNECTOR = /work.?iq|gmail|outlook|\bmail|m365|microsoft.?365|exchange/i;
/**
 * Ce qu'un outil propre à la CLI (pas un outil de Mia) fait entrer dans la conversation : raison du marquage, ou ''.
 * @param {{kind?: string, title?: string}} update annonce « tool_call » de la CLI
 */
export function cliSource(update = {}) {
  if (update.kind === 'fetch') return 'une page web lue par l’agent';
  if (MAIL_CONNECTOR.test(update.title || '')) return 'des mails lus par un connecteur';
  return '';
}

// Gmail (connecteur claude.ai) : chaque message rendu porte un champ « sender » écrit par le connecteur, pas par l'auteur du mail.
// Seuls ces trois outils, au résultat connu, sont examinés ; tout autre outil de mail marque la conversation.
const GMAIL_READ = /gmail[\W_]+(search_threads|get_thread|get_message)\s*$/i;
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/**
 * Expéditeurs des mails d'un résultat Gmail, ou null si l'un d'eux ne peut pas être établi (résultat coupé, autre forme).
 * Lus dans la structure seulement : une adresse écrite dans l'objet ou le corps ne compte jamais.
 */
export function gmailSenders(text) {
  let data;
  try { data = JSON.parse(String(text || '').trim()); } catch { return null; }
  if (!plain(data)) return null;
  if (!Object.keys(data).length) return []; // aucun mail trouvé
  const threads = 'threads' in data ? data.threads : 'messages' in data ? [data] : null;
  const messages = threads ? (Array.isArray(threads) ? threads.flatMap((t) => (Array.isArray(t?.messages) && t.messages.length ? t.messages : [null])) : [null]) : [data];
  const senders = messages.map((m) => (plain(m) && typeof m.sender === 'string' && /^[^\s@<>]+@[^\s@<>]+$/.test(m.sender.trim()) ? m.sender.trim() : null));
  return senders.includes(null) ? null : senders;
}
// Les aperçus de recherche perdent parfois les points avant le @ : adresse précise comparée sans eux. Domaine : inchangé.
const undot = (a) => { const [name, domain = ''] = String(a).toLowerCase().split('@'); return name && domain ? `${name.replaceAll('.', '')}@${domain}` : String(a).toLowerCase(); };

/**
 * Lectures de la CLI pendant un tour. Un mail Gmail n'est jugé qu'à son résultat, où figurent ses expéditeurs ; d'ici là,
 * `waiting()` le signale. Toute autre lecture non fiable marque dès son annonce (cliSource).
 */
export function cliReader(settings, mark) {
  const open = new Map(); // toolCallId → outil Gmail en cours
  const judged = new Set();
  const LATER = 'des mails lus par un connecteur';
  const settle = (id, text) => {
    const title = open.get(id);
    open.delete(id);
    judged.add(id);
    const senders = gmailSenders(text);
    if (!senders) return mark(LATER);
    const loose = /search_threads/i.test(title) ? { guard: { senders: list(settings?.guard?.senders).map(undot) } } : null;
    const outside = senders.filter((a) => !trustedSender(settings, a) && !(loose && trustedSender(loose, undot(a))));
    if (outside.length) mark(outside.length === 1 ? `un mail de ${outside[0]}` : 'des mails d’expéditeurs hors de votre liste de confiance');
  };
  return {
    waiting: () => (open.size ? LATER : ''),
    /** Annonce ou suite d'un appel d'outil de la CLI ; `text` : son résultat en entier. */
    see(u, text = '') {
      const id = u.toolCallId;
      if (id && !judged.has(id) && GMAIL_READ.test(u.title || '')) open.set(id, u.title);
      else if (u.sessionUpdate === 'tool_call') { const why = cliSource(u); if (why) mark(why); }
      if (open.has(id) && (u.status === 'completed' || u.status === 'failed')) settle(id, text);
    },
    /** Fin du tour : un mail dont le résultat n'est jamais arrivé reste non fiable. */
    end() { if (open.size) { open.clear(); mark(LATER); } },
  };
}

/**
 * Tâche de fond en mode CLI (routine, tableau de bord) : personne ne peut valider. Une lecture web de la CLI n'est
 * laissée passer que vers un site de confiance ou une adresse écrite dans la demande ; le reste suit `next`.
 */
export function headlessPermission(settings, prompt, next) {
  const allowed = new Set(urlsIn(prompt));
  return async (call = {}) => {
    const raw = call.rawInput?.url;
    if (guardOn(settings) && call.kind === 'fetch' && raw) {
      const url = normUrl(raw);
      if (!url || !(trustedDest(settings, hostOf(raw)) || allowed.has(url))) return false;
    }
    return next(call);
  };
}

// Domaines où chacun peut ouvrir une adresse : jamais proposés comme « domaine de l'entreprise ».
const PUBLIC_MAIL = /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|proton|protonmail|pm|gmx|aol|orange|wanadoo|free|sfr|neuf|laposte|bbox|numericable|zoho|mail|yandex)\.[a-z.]+$/;
/** Domaine d'un compte professionnel (« lea@exemple.fr » → « exemple.fr »), ou '' pour un compte grand public ou illisible. */
export function companyDomain(account) {
  const domain = String(account || '').trim().toLowerCase().split('@')[1] || '';
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) && !PUBLIC_MAIL.test(domain) && !/\.onmicrosoft\.com$/.test(domain) ? domain : '';
}
/** Saisie des réglages : un site par ligne (ou séparés par des espaces, virgules), gardé sous forme de nom d'hôte. */
export const parseSites = (text) => [...new Set(String(text || '').split(/[\s,;]+/).map(hostOf).filter(Boolean))];
/** Saisie des réglages : adresses ou domaines, un par ligne. */
export const parseSenders = (text) => [...new Set(String(text || '').split(/[\s,;]+/).map((s) => s.trim().toLowerCase().replace(/^@/, '')).filter((s) => /^[^@\s]*@?[a-z0-9.-]+\.[a-z]{2,}$/.test(s)))];
