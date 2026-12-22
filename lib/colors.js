// Palette de Mia : icône d'une conversation (menu ⋯) et couleur des conversations (réglage chatColor).
// nom → [libellé, clair, sombre] ; sans couleur, ou couleur inconnue de cette version : violet de Mia.
export const COLORS = {
  bleu: ['Bleu', '#1a73e8', '#8ab4f8'], cyan: ['Cyan', '#0b8a99', '#6fd6e2'], vert: ['Vert', '#1e8e3e', '#81c995'],
  orange: ['Orange', '#d56e0c', '#fcad70'], rouge: ['Rouge', '#d93025', '#f28b82'], rose: ['Rose', '#c2187a', '#ff8bcb'],
  gris: ['Gris', '#5f6368', '#bdc1c6'],
};
/** Couleurs d'une icône : la palette, et le noir (réservé aux icônes : illisible comme couleur du chat). */
export const ICON_COLORS = { ...COLORS, noir: ['Noir', '#202124', '#e8eaed'] };
export const DEFAULT_COLOR_LABEL = 'Violet (par défaut)';
/** Teinte d'une couleur de la palette selon le thème ; '' pour le violet de Mia. */
export const colorHex = (name, dark = false) => (Object.hasOwn(ICON_COLORS, name || '') ? ICON_COLORS[name][dark ? 2 : 1] : '');
