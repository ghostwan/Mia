// Jauge d'usage (réglage « Afficher l'occupation du contexte ») : part de la fenêtre de contexte du modèle
// occupée par la conversation, et, si un jeton est donné, requêtes premium GitHub Copilot du mois par rapport
// au forfait (API de facturation GitHub). Le jeton est un secret : jamais synchronisé (SECRET_PATHS).

/** Fenêtre de contexte supposée du modèle (les fournisseurs ne la donnent pas tous). */
export function contextWindow(settings, model = '') {
  const id = String(model || '').toLowerCase();
  if (settings.provider === 'anthropic' || /claude|opus|sonnet|haiku|fable/.test(id)) return 200000;
  if (settings.provider === 'copilot-cli' && settings.copilotCli?.engine === 'claude') return 200000;
  if (/gpt-4\.1|gemini/.test(id) && settings.provider !== 'copilot-cli') return 1000000;
  return 128000;
}

/** Estimation grossière : environ 3,6 caractères par token en français. */
export const estimateTokens = (chars) => Math.round(chars / 3.6);

/**
 * Occupation du contexte d'une conversation : tokens rapportés par le fournisseur au dernier échange
 * (entrée + sortie), sinon estimation à partir du texte (consignes comptées pour environ 3 000 tokens).
 */
export function contextUsage(conv, settings, model) {
  // CLI Copilot : occupation exacte annoncée par l'agent (usage_update), fenêtre réelle du modèle comprise.
  if (settings?.provider === 'copilot-cli' && conv?.cliContext?.size) {
    const { used, size } = conv.cliContext;
    return { used, window: size, ratio: Math.min(1, used / size), estimated: false, exact: true };
  }
  const window = contextWindow(settings, model);
  const messages = conv?.messages || [];
  const lastCompact = messages.map((m) => !!m.compact).lastIndexOf(true);
  const live = messages.slice(Math.max(0, lastCompact));
  const reported = [...live].reverse().find((m) => m.role === 'assistant' && m.lastInput);
  const used = reported
    ? reported.lastInput + (reported.lastOutput || 0) + estimateTokens(live.slice(live.indexOf(reported) + 1).reduce((n, m) => n + String(m.api ?? m.text ?? '').length, 0))
    : 3000 + estimateTokens(live.reduce((n, m) => n + String(m.api ?? m.text ?? '').length, 0));
  return { used, window, ratio: Math.min(1, used / window), estimated: !reported };
}

const GH = 'https://api.github.com';
const headers = (token) => ({ Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' });

/**
 * Forfait Copilot : d'abord l'API interne de Copilot (celle des éditeurs : « premium_interactions », valable aussi pour
 * une licence Business ou Enterprise payée par l'organisation, en crédits), sinon le rapport de facturation personnel
 * (requêtes premium du mois, seulement pour une licence payée par l'utilisateur). Jeton : celui des réglages
 * (settings.usage.githubToken). Mis en cache 10 minutes (clé locale « copilotQuota »).
 * @returns {Promise<{used:number, limit:number, at:number, reset?:string, plan?:string} | {error:string} | null>}
 */
export async function copilotQuota(settings, { refresh = false } = {}) {
  const { copilotQuota: cached } = await chrome.storage.local.get('copilotQuota');
  const token = settings.usage?.githubToken?.trim();
  if (!token) return null;
  const allowance = Number(settings.usage?.copilotAllowance) || 300;
  if (!refresh && cached?.at > Date.now() - 600000) return { limit: allowance, ...cached };
  try {
    const res = await fetch(`${GH}/copilot_internal/user`, { headers: headers(token) });
    const data = res.ok ? await res.json() : {};
    const q = data.quota_snapshots?.premium_interactions;
    if (q && !q.unlimited && q.entitlement) {
      const value = { used: Math.round((q.entitlement - q.remaining) * 10) / 10, limit: q.entitlement, at: Date.now(),
        reset: data.quota_reset_date_utc || data.quota_reset_date || '', plan: data.copilot_plan || '' };
      await chrome.storage.local.set({ copilotQuota: value });
      return value;
    }
  } catch { /* repli sur le rapport de facturation */ }
  try {
    const me = await fetch(`${GH}/user`, { headers: headers(token) });
    if (!me.ok) throw new Error(`jeton refusé (${me.status})`);
    const { login } = await me.json();
    const now = new Date();
    const res = await fetch(`${GH}/users/${encodeURIComponent(login)}/settings/billing/premium_request/usage?year=${now.getUTCFullYear()}&month=${now.getUTCMonth() + 1}`, { headers: headers(token) });
    if (!res.ok) throw new Error(res.status === 403 || res.status === 404 ? `accès refusé (${res.status}) : le jeton doit avoir la permission « Plan » en lecture (ou, jeton classique, la portée user)` : `GitHub ${res.status}`);
    const data = await res.json();
    const items = data.usageItems || data.usage_items || [];
    const used = items.filter((i) => /copilot/i.test(i.product || i.sku || 'copilot'))
      .reduce((n, i) => n + Number(i.grossQuantity ?? i.gross_quantity ?? i.quantity ?? 0), 0);
    const value = { used: Math.round(used * 10) / 10, at: Date.now() };
    await chrome.storage.local.set({ copilotQuota: value });
    return { ...value, limit: allowance };
  } catch (e) {
    return { error: e.message };
  }
}

// ---------- Demander une extension du budget Copilot (fonction discrète, settings.usage.extensionUrl) ----------
// Certaines organisations donnent un budget mensuel de crédits et un portail interne pour en demander plus. Mia n'en
// connaît aucun : l'adresse est saisie à la main (LOCKED). Elle ouvre la demande ; la confirmation reste à l'utilisateur.

/** Le portail n'accepte une demande que sous ce nombre de crédits restants. */
export const EXTENSION_BELOW = 1000;

/** Adresse du portail, https:// ajouté au besoin ; '' si elle ne convient pas (http seulement sur l'ordinateur même). */
export function extensionPortal(value) {
  const raw = String(value || '').trim();
  if (!raw || /\s/.test(raw)) return '';
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    return u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname)) ? u.href : '';
  } catch { return ''; }
}

/** Adresse à ouvrir si une extension peut être demandée, sinon ''. Crédits lus dans le forfait seulement (`plan`) : le repli compte des requêtes. */
export function extensionUrl(settings, quota) {
  if (settings.provider !== 'copilot-cli' || settings.copilotCli?.engine === 'claude') return '';
  if (!quota || quota.error || quota.plan === undefined || !(quota.limit - quota.used < EXTENSION_BELOW)) return '';
  return extensionPortal(settings.usage?.extensionUrl);
}

/** Dans la page : ouvre la boîte de dialogue de demande. Seul un bouton qui annonce une boîte de dialogue est cliqué, jamais une confirmation. */
export function openExtensionDialog() {
  if (document.querySelector('dialog[open], [role="dialog"]')) return true;
  const button = [...document.querySelectorAll('button[aria-haspopup="dialog"]')].find((b) => !b.disabled && /\bextension\b/i.test(b.textContent));
  button?.click();
  return !!button;
}

/** Ouvre le portail dans un onglet, puis la demande dès que la page est prête (connexion de l'entreprise comprise, 1 min). */
export async function requestExtension(url, { wait = 60000 } = {}) {
  const tab = await chrome.tabs.create({ url });
  const { origin } = new URL(url);
  for (const end = Date.now() + wait; Date.now() < end;) {
    await new Promise((r) => setTimeout(r, 500));
    const now = await chrome.tabs.get(tab.id).catch(() => null);
    if (!now) return false; // onglet fermé
    if (now.status !== 'complete' || !now.url?.startsWith(`${origin}/`)) continue;
    const [{ result } = {}] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: openExtensionDialog }).catch(() => []);
    if (result) return true;
  }
  return false;
}

// ---------- Forfait Claude (Claude Code connecté par un abonnement claude.ai) ----------
// L'adaptateur ACP de Claude Code répond lui-même à la commande « /usage » (sans tour de modèle) par du Markdown :
// « **5-hour limit** — **24%** · Resets Dec 5, 7:10 PM GMT+1 », une ligne par limite. API marquée expérimentale
// par Anthropic : un format inconnu donne une liste vide, jamais une erreur.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const LIMIT_LABELS = [[/^5-hour limit$/i, 'Limite de 5 heures'], [/^Weekly · all models$/i, 'Hebdomadaire · tous les modèles'], [/^Weekly · (.+)$/i, 'Hebdomadaire · $1']];

/** Date de réinitialisation « Dec 5, 7:10 PM GMT+1 » (heure locale de l'ordinateur, sans année). */
function claudeReset(text, now) {
  const m = /^([a-z]{3})\w*\s+(\d{1,2}),?\s+(\d{1,2}):(\d{2})\s*([ap]m)?/i.exec(String(text || '').trim());
  const month = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  if (month < 0) return null;
  let hour = Number(m[3]) % (m[5] ? 12 : 24);
  if (/pm/i.test(m[5] || '')) hour += 12;
  const at = new Date(now.getFullYear(), month, Number(m[2]), hour, Number(m[4]));
  if (at < now - 86400000) at.setFullYear(at.getFullYear() + 1); // passage à l'année suivante
  return at;
}

/** @returns {{ plan: string, limits: { label: string, ratio: number, reset: Date|null }[] }} */
export function parseClaudeUsage(md, now = new Date()) {
  const text = String(md || '').replace(/\\([\\`*_[\]<>|])/g, '$1');
  const plan = /Claude (\S+) subscription usage/i.exec(text)?.[1] || '';
  const limits = [];
  for (const m of text.matchAll(/^\*\*(.+?)\*\*\s+—\s+\*\*([\d.]+)\s*%\*\*(?:\s+·\s+Resets\s+(.+))?$/gm)) {
    const label = LIMIT_LABELS.reduce((l, [re, fr]) => (re.test(l) ? l.replace(re, fr) : l), m[1].trim());
    limits.push({ label, ratio: Math.min(1, Number(m[2]) / 100), reset: claudeReset(m[3], now) });
  }
  return { plan: plan && plan.charAt(0).toUpperCase() + plan.slice(1), limits };
}
