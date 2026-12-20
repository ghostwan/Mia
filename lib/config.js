// Identifiant fixe de Mia (clé publique release/manifest-key.txt, dans le manifest.json du dépôt comme du zip) :
// le même sur tous les ordinateurs, ce qui garde les raccourcis clavier synchronisés par Chrome cohérents.
export const RELEASE_ID = 'miaaejifbjokdhceagmhfddbdpnogpop';
// Copie du dépôt (mode développement : « Recharger Mia », badge « MAJ », auto-amélioration, outils par script).
// Le zip publié a le même identifiant : release/build.sh passe cette valeur à false.
export const DEV_COPY = true;
// Versions officielles de Mia (zip et installateurs des outils), publiées par l'action « Release officielle »
// dans les releases de ce dépôt. Remplacé au build par MIA_RELEASE_REPO (dépôt qui lance la release, pour un fork).
export const RELEASE_REPO = 'ghostwan/Mia';
/**
 * Version affichée. Une release a trois nombres (« 2.0.0 ») ; entre deux releases, chaque changement monte un
 * 4ᵉ nombre, le build (« 2.0.0.3 » → « 2.0.0 · build 3 »).
 */
export function versionLabel(v = chrome.runtime.getManifest().version) {
  const [a, b, c, build] = String(v).split('.');
  if (!build) return String(v);
  return `${a}.${b}.${c} · build ${build}`;
}
export const RELEASES = `https://github.com/${RELEASE_REPO}/releases/latest`;
export const TOOLS_INSTALLERS = {
  mac: `${RELEASES}/download/Mia-Outils-macOS.pkg`,
  linux: `${RELEASES}/download/mia-outils-linux.run`,
  win: `${RELEASES}/download/Mia-Outils-Windows.exe`,
};

/** Système de cet ordinateur pour les outils de Mia : 'mac', 'linux', 'win' ou '' (ChromeOS, Android…). */
export function toolsOs(nav = globalThis.navigator) {
  const platform = nav?.userAgentData?.platform || nav?.platform || '';
  if (/Mac/i.test(platform)) return 'mac';
  if (/Win/i.test(platform)) return 'win';
  if (/Linux|X11/i.test(platform) && !/Android|CrOS/i.test(nav?.userAgent || '')) return 'linux';
  return '';
}

/** Commande d'installation de l'hôte natif depuis une copie du dépôt (script de native/). */
export function devInstallCommand(id, { transcription = false } = {}, os = toolsOs()) {
  // Seul un identifiant Chrome (32 lettres) se passe : dans Firefox, l'installateur écrit de toute façon son manifeste.
  id = /^[a-p]{32}$/.test(id || '') ? ` ${id}` : '';
  return os === 'win'
    ? `powershell -ExecutionPolicy Bypass -File native\\install.ps1${id}${transcription ? ' -Transcription' : ''}`
    : `sh native/install.sh${id}${transcription ? ' --transcription' : ''}`;
}

/** Installateur des outils pour ce système, si cette extension est la version distribuée ('' sinon). */
export function toolsInstaller(dev = DEV_COPY) {
  if (dev) return '';
  return TOOLS_INSTALLERS[toolsOs()] || '';
}
