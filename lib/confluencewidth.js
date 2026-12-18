// Largeur des pages Confluence modifiées par un connecteur MCP (mode CLI) : l'API réécrit le contenu sans garder la
// propriété de largeur (content-appearance-published), et Confluence Cloud passe alors la page en pleine largeur.
// Avec le service Confluence de Mia (session du navigateur), la largeur lue avant l'écriture est rétablie après.
import { atlassian } from './tools.js';
import { serviceOn } from './storage.js';

const PROPS = ['content-appearance-published', 'content-appearance-draft'];
// Outil de mise à jour d'une page : updateConfluencePage, confluence_update_page(_section), updateConfluenceContent…
export const UPDATE_PAGE = /update[\w\s-]*(page|content)|updateConfluence/i;
const ID_KEYS = ['pageId', 'page_id', 'contentId', 'content_id', 'id'];

/** Identifiant de la page visée par l'appel d'outil, ou ''. */
export function pageIdOf(input) {
  for (const k of ID_KEYS) { const v = input?.[k]; if (/^\d+$/.test(String(v ?? '').trim())) return String(v).trim(); }
  return '';
}

const root = (settings) => (serviceOn(settings, 'confluence') ? (settings.services.confluence.baseUrl || '').trim().replace(/\/+$/, '') : '');
const propUrl = (r, id, key) => `${r}/rest/api/content/${id}/property/${key}`;

/** Largeur publiée de la page ('fixed-width', 'full-width', 'default'…), '' si non définie, null si illisible. */
export async function readWidth(settings, id) {
  const r = root(settings);
  if (!r || !id) return null;
  try { return String((await atlassian(propUrl(r, id, PROPS[0]), 'Confluence')).value || ''); } catch (e) { return e.status === 404 ? '' : null; }
}

/** Pose la largeur (publiée et brouillon, pour que l'éditeur l'ouvre pareil). */
export async function setWidth(settings, id, value) {
  const r = root(settings);
  for (const key of PROPS) {
    let prop = null;
    try { prop = await atlassian(propUrl(r, id, key), 'Confluence'); } catch (e) { if (e.status !== 404) throw e; }
    if (prop) await atlassian(propUrl(r, id, key), 'Confluence', { method: 'PUT', body: { key, value, version: { number: (prop.version?.number || 1) + 1 } } });
    else await atlassian(`${r}/rest/api/content/${id}/property`, 'Confluence', { method: 'POST', body: { key, value } });
  }
}

/**
 * Suivi d'une mise à jour de page par la CLI : `before(id)` au moment où l'appel est annoncé (avant l'écriture),
 * `after(id)` une fois l'appel réussi. Rend la largeur rétablie, ou '' si rien à faire.
 * Sans largeur définie avant (ancien défaut : largeur fixe), une page passée en pleine largeur revient en largeur fixe.
 */
export function widthGuard(settings) {
  const seen = new Map();
  return {
    before(id) { if (root(settings) && id && !seen.has(id)) seen.set(id, readWidth(settings, id)); },
    async after(id) {
      if (!seen.has(id)) return '';
      const was = await seen.get(id);
      seen.delete(id);
      if (was === null) return '';
      const now = await readWidth(settings, id);
      const want = was || 'fixed-width';
      if (now === null || now === want || (!was && now !== 'full-width')) return '';
      await setWidth(settings, id, want);
      return want;
    },
  };
}
