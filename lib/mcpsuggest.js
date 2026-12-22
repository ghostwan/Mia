// Suggestions de connecteurs MCP selon le site visité, façon Dia (expérimental, mode CLI) : sur Notion, Jira,
// Outlook…, une puce discrète propose le connecteur du service s'il n'est pas déjà dans la CLI de cet ordinateur.

const REGISTRY = 'https://github.com/mcp';

/**
 * Catalogue : domaine visité → connecteur. `key` se retrouve dans le nom ou le libellé du serveur listé par la
 * CLI (/mcp) quand il est installé ; `repo` mène à sa page du registre MCP de GitHub (à défaut, le registre).
 */
export const MCP_CATALOG = [
  { id: 'atlassian', label: 'Atlassian', key: 'atlassian', repo: 'atlassian/atlassian-mcp-server', hosts: /(^|\.)(atlassian\.net|atlassian\.com|jira\.com|trello\.com)$/ },
  { id: 'notion', label: 'Notion', key: 'notion', repo: 'makenotion/notion-mcp-server', hosts: /(^|\.)notion\.(so|site|com)$/ },
  { id: 'workiq', label: 'Work IQ (Microsoft 365)', key: 'workiq', repo: 'microsoft/work-iq', hosts: /(^|\.)(outlook\.office\.com|outlook\.office365\.com|outlook\.cloud\.microsoft|teams\.microsoft\.com|teams\.cloud\.microsoft|m365\.cloud\.microsoft|sharepoint\.com|office\.com)$/ },
  { id: 'google', label: 'Google Workspace', key: 'google', hosts: /^(calendar|docs|drive|mail|sheets|slides)\.google\.com$/ },
  { id: 'gitlab', label: 'GitLab', key: 'gitlab', hosts: /(^|\.)gitlab\.com$/ },
  { id: 'figma', label: 'Figma', key: 'figma', hosts: /(^|\.)figma\.com$/ },
  { id: 'linear', label: 'Linear', key: 'linear', hosts: /(^|\.)linear\.app$/ },
  { id: 'sentry', label: 'Sentry', key: 'sentry', repo: 'getsentry/sentry-mcp', hosts: /(^|\.)sentry\.io$/ },
  { id: 'supabase', label: 'Supabase', key: 'supabase', repo: 'supabase-community/supabase-mcp', hosts: /(^|\.)supabase\.(com|co)$/ },
];

export const mcpPage = (entry) => (entry.repo ? `${REGISTRY}/${entry.repo}` : REGISTRY);

const flat = (v) => String(v || '').toLowerCase().replace(/[\s_-]+/g, '');

/**
 * Connecteur à proposer pour la page `url`, ou null. Seulement en mode CLI Copilot, case cochée, liste des
 * serveurs de la CLI connue (sinon on ne sait pas s'il est déjà installé), connecteur absent de cette liste
 * (même coupé pour Mia : l'utilisateur le connaît) et pas écarté par « Ne plus proposer ».
 */
export function mcpSuggestion(settings, url) {
  if (!settings?.experimental?.mcpSuggest) return null;
  let host;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return null; }
  return missingConnectors(settings).find((e) => e.hosts.test(host)) || null;
}

/** Connecteurs du catalogue absents de la CLI et pas écartés ; aucun hors mode CLI ou si sa liste est inconnue. */
export function missingConnectors(settings) {
  const seen = settings?.mcpSeen;
  if (settings?.provider !== 'copilot-cli' || !Array.isArray(seen)) return [];
  const installed = (e) => seen.some((s) => flat(s.name).includes(e.key) || flat(s.label).includes(e.key));
  return MCP_CATALOG.filter((e) => !(settings.mcpSuggestHidden || []).includes(e.id) && !installed(e));
}
