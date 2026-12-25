// Outlook et Teams : une seule fonction (services.m365.enabled, `microsoftOn` de lib/storage.js), plusieurs accès que
// Mia essaie dans cet ordre, du plus complet au dernier recours. Réglages → Fonctions & services les présente tels quels,
// et « État de Mia » dit lequel sert.
//   1. entra   : application Entra connectée (Microsoft Graph, lib/m365.js)
//   2. workiq  : connecteur Work IQ de la CLI Copilot ou de Claude Code
//   3. session : session d'un onglet Teams ou Outlook réutilisée pour Microsoft Graph (lib/m365session.js)
//   4. pages   : lecture des pages Teams et Outlook, dans la fenêtre de Mia ou dans vos onglets (lib/context.js)
import { cliConnector, microsoftOn } from './storage.js';

export const ACCESS = ['entra', 'workiq', 'session', 'pages'];
export const ACCESS_LABELS = {
  entra: 'Application Entra',
  workiq: 'Work IQ',
  session: 'Session d’un onglet',
  pages: 'Lecture des pages',
};
const flat = (v) => String(v || '').toLowerCase().replace(/[\s_-]+/g, '');

/**
 * État de chaque accès : { id, label, state, detail }. state : 'ok' (utilisable), 'off' (coupé dans les réglages),
 * 'no' (indisponible sur ce poste). `status` : celui de m365Status (mode 'app', 'session', 'session-limited', 'none').
 */
export function accessRows(settings, status = {}) {
  const m = settings.services?.m365 || {};
  const cli = settings.provider === 'copilot-cli';
  const row = (id, state, detail) => ({ id, label: ACCESS_LABELS[id], state, detail });
  const entra = status.mode === 'app' ? row('entra', 'ok', `Connectée${status.account ? ` (${status.account})` : ''} : mails, conversations et agenda par Microsoft Graph.`)
    : row('entra', 'no', m.clientId ? 'Application renseignée, pas encore connectée.' : 'Aucune application renseignée : à demander à votre service informatique.');
  let workiq;
  if (!cli) workiq = row('workiq', 'no', 'Avec Copilot CLI ou Claude Code seulement.');
  else if (settings.copilotCli?.workiqOff) workiq = row('workiq', 'off', 'Désactivé pour Mia.');
  else if (!Array.isArray(settings.mcpSeen)) workiq = row('workiq', 'ok', 'Supposé présent : listez les serveurs MCP (Réglages → Modèle) pour le confirmer.');
  else if (cliConnector(settings, 'workiq')) workiq = row('workiq', 'ok', 'Connecté dans la CLI : mails, réunions et Teams.');
  else workiq = row('workiq', 'no', settings.mcpSeen.some((s) => flat(`${s.name}${s.label}`).includes('workiq')) ? 'Présent dans la CLI, mais pas connecté.' : 'Absent de la CLI.');
  const session = m.session === false ? row('session', 'off', 'Désactivée.')
    : status.mode === 'session' ? row('session', 'ok', 'Jeton utilisable trouvé dans un onglet ouvert : Microsoft Graph, sans rien configurer.')
      : row('session', 'no', status.mode === 'session-limited' ? 'Jeton trouvé, limité à l’annuaire : insuffisant pour les mails et les conversations.' : 'Aucun jeton lisible : ouvrez Teams ou Outlook, connecté, dans un onglet.');
  const pages = row('pages', 'ok', settings.todoTabs !== false ? 'Mia ouvre Teams et Outlook en arrière-plan, dans sa propre fenêtre réduite, lit ce qui est affiché, puis la referme.' : 'Mia lit les onglets Teams et Outlook que vous avez ouverts.');
  return [entra, workiq, session, pages];
}

/** Accès qui sert : le premier utilisable, dans l'ordre ; null si la fonction n'est pas activée. */
export const usedAccess = (settings, status) => (microsoftOn(settings) ? accessRows(settings, status).find((r) => r.state === 'ok') || null : null);
