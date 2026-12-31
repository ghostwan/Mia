// Jeu d'icônes du chat : traits vectoriels homogènes (24 × 24, trait 1,8, couleur du texte), pour remplacer
// les emojis et symboles de tailles et de couleurs différentes.
const PATHS = {
  share: '<path d="M12 14.5V3.5M7.5 8 12 3.5 16.5 8"/><path d="M5 12.5v6A2 2 0 0 0 7 20.5h10a2 2 0 0 0 2-2v-6"/>',
  catalog: '<rect x="3.5" y="4" width="4.5" height="16" rx="1.2"/><rect x="9.5" y="4" width="4.5" height="16" rx="1.2"/><path d="m15.6 5.4 3.6-1 2.6 15-3.6 1z"/>',
  merge: '<circle cx="6.5" cy="5.5" r="2"/><circle cx="6.5" cy="18.5" r="2"/><circle cx="17.5" cy="12" r="2"/><path d="M6.5 7.5v9M6.5 9.5c0 2.5 2 2.5 4.5 2.5h4.5"/>',
  shield: '<path d="M12 3.5 5 6v5.5c0 4.3 2.9 7.5 7 9 4.1-1.5 7-4.7 7-9V6Z"/><path d="m9 12 2.2 2.2L15.2 10"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.3 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.3-3.5-8.5S9.6 5.9 12 3.5Z"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5"/><path d="M3.5 3.5v5h5M12 7.5V12l3 2"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  'eye-off': '<path d="M9.9 5.8A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.6 3.4M6.6 6.6C3.9 8.3 2.5 12 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4.6-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3.5 3.5l17 17"/>',
  bold: '<path d="M7.5 5h5.2a3.4 3.4 0 0 1 0 6.8H7.5zM7.5 11.8h6a3.6 3.6 0 0 1 0 7.2h-6z"/>',
  italic: '<path d="M10.5 5h7M6.5 19h7M14 5l-4 14"/>',
  underline: '<path d="M7 4.5v6.5a5 5 0 0 0 10 0V4.5M6 20h12"/>',
  'text-color': '<path d="M7 15.5 12 4l5 11.5M8.8 11.5h6.4"/><path d="M5.5 20h13" stroke="#c92a2a" stroke-width="2.6"/>',
  copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  speaker: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  cloud: '<path d="M7 18.5a4 4 0 0 1-.6-7.95 5.6 5.6 0 0 1 10.9-1.3A4.7 4.7 0 0 1 16.8 18.5Z"/>',
  temp: '<path d="M12 3.5a7 7 0 0 0-7 7v9.5l2.4-1.9 2.3 1.9 2.3-1.9 2.3 1.9 2.3-1.9L19 20v-9.5a7 7 0 0 0-7-7Z"/><path d="M9.5 10.5v.8M14.5 10.5v.8"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>',
  sort: '<path d="M8 19V5M4.5 8.5 8 5l3.5 3.5"/><path d="M16 5v14M12.5 15.5 16 19l3.5-3.5"/>',
  timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 1.5M9.5 3h5M12 3v3"/>',
  pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
  play: '<path d="M8 5.5v13l10.5-6.5Z"/>',
  refresh: '<path d="M20 11.5A8 8 0 0 0 6 6.5L3.5 9M3.5 4v5h5"/><path d="M4 12.5A8 8 0 0 0 18 17.5l2.5-2.5M20.5 20v-5h-5"/>',
  settings: '<path d="M20 7h-8.5M12.5 17H4"/><circle cx="7" cy="7" r="2.8"/><circle cx="17" cy="17" r="2.8"/>',
  split: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M12 4.5v15"/>',
  at: '<circle cx="12" cy="12" r="3.8"/><path d="M15.8 8.2v5.3a2.7 2.7 0 0 0 5.2 1A9 9 0 1 0 17 19.6"/>',
  star: '<path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8Z"/>',
  sparkles: '<path d="M12 3.5 13.8 9 19.5 11 13.8 13 12 18.5 10.2 13 4.5 11 10.2 9Z"/><path d="M19 3.5v3M17.5 5h3"/>',
  zap: '<path d="M13 3.5 5 13.5h6l-1 7 8-10h-6Z"/>',
  pin: '<path d="M12 20.5s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><circle cx="12" cy="9.5" r="2.4"/>',
  book: '<path d="M4.5 5.5A2 2 0 0 1 6.5 3.5h13v14h-13a2 2 0 0 0-2 2Z"/><path d="M4.5 19.5a2 2 0 0 0 2 2h13v-4"/>',
  // Symboles de conversation (avec d'autres du jeu : CONV_GLYPHS de sidepanel.js)
  mia: '<path d="M12 3.5c1 5 3.5 7.5 8.5 8.5-5 1-7.5 3.5-8.5 8.5-1-5-3.5-7.5-8.5-8.5 5-1 7.5-3.5 8.5-8.5Z"/>',
  heart: '<path d="M12 20S3.5 15.2 3.5 9.2A4.7 4.7 0 0 1 12 6.4a4.7 4.7 0 0 1 8.5 2.8C20.5 15.2 12 20 12 20Z"/>',
  chat: '<path d="M6.5 4.5h11a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H12l-5 4v-4h-.5a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3Z"/>',
  home: '<path d="M3.5 11.5 12 4l8.5 7.5"/><path d="M6 9.5V20h12V9.5M10 20v-5.5h4V20"/>',
  bug: '<path d="M7.5 11a4.5 4.5 0 0 1 9 0v4a4.5 4.5 0 0 1-9 0ZM9 7.2 7 4.5M15 7.2l2-2.7M7.5 13h-4M20.5 13h-4M7.8 9.8 4.5 8M16.2 9.8 19.5 8M7.9 16.5 4.5 19M16.1 16.5l3.4 2.5M12 11v8"/>',
  rocket: '<path d="M12 3c3 2 4.5 5 4.5 8.5v5h-9v-5C7.5 8 9 5 12 3Z"/><path d="M7.5 11.5 4.5 15v4l3-2.5M16.5 11.5l3 3.5v4l-3-2.5M12 19v2.5"/><circle cx="12" cy="10" r="1.6"/>',
  plane: '<path d="M20.5 3.5 3.5 10l6.5 3.5L14 20.5Z"/><path d="M20.5 3.5 10 13.5"/>',
  music: '<path d="M9 17.5V5.5l10-2v12"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/>',
  cart: '<path d="M3 4.5h2.5L8 15.5h9.5l2.5-8H6.3"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="16" cy="19" r="1.4"/>',
  chart: '<path d="M4 20h16M7 16.5v-5M12 16.5v-11M17 16.5v-8"/>',
  // Skills intégrés
  summary: '<path d="M8 6.5h12M8 12h12M8 17.5h7"/><circle cx="4.5" cy="6.5" r=".8"/><circle cx="4.5" cy="12" r=".8"/><circle cx="4.5" cy="17.5" r=".8"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1.1 1.3 1.1 2.2h5c0-.9.5-1.7 1.1-2.2A6 6 0 0 0 12 3Z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  scale: '<path d="M12 4v16M7 20h10M5 8h14M5 8l-2.5 6a3 3 0 0 0 5 0Zm14 0-2.5 6a3 3 0 0 0 5 0Z"/>',
  timeline: '<path d="M6.5 3.5v17"/><circle cx="6.5" cy="7.5" r="2"/><circle cx="6.5" cy="16.5" r="2"/><path d="M11.5 7.5h9M11.5 16.5h9"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  palette: '<path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.3-1-1.6-1-2.6 0-1 .8-1.7 1.8-1.7h2.1c2.1 0 3.8-1.6 3.8-3.8 0-4-3.8-7.2-8.5-7.2Z"/><circle cx="7.8" cy="11" r="1.1"/><circle cx="10.5" cy="7.3" r="1.1"/><circle cx="15" cy="7.6" r="1.1"/>',
  pen: '<path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5Z"/><path d="m13.5 7 3 3"/>',
  spell: '<path d="M4 16 8 6l4 10M5.5 12.5h5"/><path d="m13 15.5 2.5 2.5 5-5.5"/>',
  reply: '<path d="M9.5 8 4 13l5.5 5"/><path d="M4 13h10a6 6 0 0 1 6 6"/>',
  translate: '<path d="M4 5.5h9M8.5 3.5v2M11 5.5c-.8 3.8-3.3 6.8-6.5 8.5M6.5 9c1 2 2.8 3.8 5 5"/><path d="m12.5 20.5 4-9 4 9M14 17.5h5"/>',
  table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10"/>',
  outline: '<path d="M4 5.5h16M8 10h12M8 14.5h12M4 19h16"/>',
  quote: '<path d="M9.5 7H6a1.5 1.5 0 0 0-1.5 1.5V12A1.5 1.5 0 0 0 6 13.5h2.5V15a2.5 2.5 0 0 1-2.5 2.5M19.5 7H16a1.5 1.5 0 0 0-1.5 1.5V12a1.5 1.5 0 0 0 1.5 1.5h2.5V15a2.5 2.5 0 0 1-2.5 2.5"/>',
  checklist: '<path d="m3.5 6.5 1.5 1.5 3-3M3.5 12.5 5 14l3-3M3.5 18.5 5 20l3-3M11.5 7h9M11.5 13h9M11.5 19h9"/>',
  code: '<path d="m8.5 7.5-5 4.5 5 4.5M15.5 7.5l5 4.5-5 4.5M13.5 4.5l-3 15"/>',
  terminal: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="m7.5 9.5 3 2.5-3 2.5M12.5 15h4"/>',
  send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  branch: '<circle cx="6.5" cy="5.5" r="2"/><circle cx="6.5" cy="18.5" r="2"/><circle cx="17.5" cy="7.5" r="2"/><path d="M6.5 7.5v9M17.5 9.5a6 6 0 0 1-6 6h-5"/>',
  cap: '<path d="m2.5 9.5 9.5-5 9.5 5-9.5 5Z"/><path d="M6.5 11.5v4.5c2.8 2 8.2 2 11 0v-4.5M21.5 9.5v5"/>',
  clipboard: '<rect x="5" y="4.5" width="14" height="16" rx="2.5"/><path d="M9 4.5V3.5h6v1M9 11h6M9 15h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  pushpin: '<path d="M8.5 4h7M10 4v5.5L7 13.5h10l-3-4V4M12 13.5V20"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  prev: '<path d="m14.5 6-6 6 6 6"/>',
  next: '<path d="m9.5 6 6 6-6 6"/>',
  topics: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.2"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
  alert: '<path d="M12 4 3.5 19h17L12 4Z"/><path d="M12 10v4.5M12 17h.01"/>',
  pulse: '<path d="M3 12.5h4l2.5-6 4.5 12 2.5-6H21"/>',
  minus: '<path d="M6.5 12h11"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  note: '<path d="M5.5 3.5h9l4 4v13h-13Z"/><path d="M14.5 3.5v4h4M8.5 12h7M8.5 16h5"/>',
  brain: '<path d="M9 4.5a3 3 0 0 0-3 3 3 3 0 0 0-1.5 5.3A3 3 0 0 0 7 18a2.5 2.5 0 0 0 5 .5V6.5A2 2 0 0 0 9 4.5ZM15 4.5a3 3 0 0 1 3 3 3 3 0 0 1 1.5 5.3A3 3 0 0 1 17 18a2.5 2.5 0 0 1-5 .5"/>',
  folder: '<path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/>',
  mic: '<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z"/><path d="M19 11a7 7 0 0 1-14 0M12 18v3"/>',
  todo: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6 7l1 12.5a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5L18 7M10 11v6M14 11v6"/>',
  unarchive: '<rect x="3.5" y="4.5" width="17" height="4.5" rx="1.5"/><path d="M5 9v9.5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M12 18v-6M9.5 14.5 12 12l2.5 2.5"/>',
  eraser: '<path d="M13.5 4.5l6 6a1.5 1.5 0 0 1 0 2.1L12.1 20H8.4l-3.9-3.9a1.5 1.5 0 0 1 0-2.1l6.9-9.5a1.5 1.5 0 0 1 2.1 0zM8.5 9.5l6.5 7M8.4 20H20"/>',
  compact: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  overflow: '<path d="M6.5 6.5 12 12l-5.5 5.5M12.5 6.5 18 12l-5.5 5.5"/>',
  more: '<circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>',
  archive: '<rect x="3.5" y="4.5" width="17" height="4.5" rx="1.5"/><path d="M5 9v9.5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/>',
  pages: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
  expand: '<path d="M14 4.5h5.5V10M10 19.5H4.5V14M19.5 4.5l-6 6M4.5 19.5l6-6"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="8.8" cy="9.6" r="1.6"/><path d="m4 17 5-4.5 3.5 3 3-2.5 5 4.5"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 19.5h15"/>',
  video: '<rect x="3" y="6" width="12.5" height="12" rx="2.5"/><path d="m15.5 10.8 5.5-3v8.4l-5.5-3"/>',
  laptop: '<rect x="5" y="5" width="14" height="10" rx="1.8"/><path d="M2.5 18.5h19"/>',
  server: '<rect x="3.5" y="4" width="17" height="7" rx="2"/><rect x="3.5" y="13" width="17" height="7" rx="2"/><path d="M7.5 7.5h.01M7.5 16.5h.01M11 7.5h5.5M11 16.5h5.5"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4.5 7.5 7.5 5.5 7.5-5.5"/>',
  external: '<path d="M13.5 4.5h6v6M19.5 4.5 11 13"/><path d="M17.5 14v4a2 2 0 0 1-2 2h-9.5a2 2 0 0 1-2-2V8.5a2 2 0 0 1 2-2h4"/>',
  plug: '<path d="M9 3.5V8M15 3.5V8M6.5 8h11v2.5a5.5 5.5 0 0 1-11 0Z"/><path d="M12 16v4.5"/>',
};

/**
 * Icône d'onglet de chaque outil de Mia : son symbole en blanc sur le violet de Mia (l'étoile reste au chat). Fichiers
 * icons/pages/<nom>.svg, écrits par `node tests/tools/page-icons.mjs` (vérifiés par unit/page-icons.mjs).
 */
export const PAGE_ICONS = {
  todo: 'todo', dashboard: 'calendar', meetings: 'timeline', topics: 'topics', recorder: 'mic', pages: 'pages', catalog: 'catalog', usage: 'chart', diagnostic: 'pulse', options: 'settings',
};

/** Icône de chaque skill intégré (par identifiant) ; skills personnels ⚡ et skills du dépôt 📚 à part. */
const SKILL_ICONS = {
  resumer: 'summary', expliquer: 'bulb', analyser: 'search', comparer: 'scale', recap: 'calendar', reformuler: 'pen',
  corriger: 'spell', repondre: 'reply', traduire: 'translate', tableau: 'table', sommaire: 'outline', citations: 'quote',
  actions: 'checklist', review: 'code', pr: 'branch', quiz: 'cap', todo: 'clipboard', tache: 'plus', note: 'note', compact: 'compact', clear: 'eraser',
  retenir: 'brain', salles: 'pin', reunions: 'folder', sujets: 'topics', terminal: 'terminal', focus: 'timer',
};
export const skillIcon = (skill) => (skill?.repo ? 'book' : skill?.custom ? 'zap' : SKILL_ICONS[skill?.id] || 'sparkles');

/** Tracé (contenu du <svg>) d'une icône du jeu, pour la dessiner hors du DOM. */
export const iconPath = (name) => PATHS[name] || '';

/** Élément <svg> de l'icône demandée (repli : étincelles). */
export const icon = (name, className = 'i') => drawnIcon(PATHS[name] || PATHS.sparkles, className);

/** Élément <svg> d'un tracé : du jeu, ou dessiné par le modèle et passé par cleanIcon (lib/convicon.js), jamais autrement. */
export function drawnIcon(path, className = 'i') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = path;
  return svg;
}
