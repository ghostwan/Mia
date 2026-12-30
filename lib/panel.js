// Ouvre le panneau latéral de Mia depuis une page de l'extension (to-do, tableau de bord, enregistreur).
// Le panneau est propre à chaque onglet (cf. background.js) : on l'active sur cet onglet avant de l'ouvrir,
// sans await pour rester dans le geste de l'utilisateur.
import './firefox.js'; // Firefox : chrome.sidePanel → barre latérale
let tabId = null;
chrome.tabs?.getCurrent?.().then((t) => { tabId = t?.id ?? null; }, () => {});

export function openSidePanel(windowId) {
  try {
    if (tabId != null) {
      chrome.sidePanel.setOptions({ tabId, enabled: true, path: `sidepanel/sidepanel.html?tab=${tabId}` }).catch(() => {});
      chrome.sidePanel.open({ tabId, windowId: windowId ?? undefined }).catch(() => {});
    } else if (windowId != null) chrome.sidePanel.open({ windowId }).catch(() => {});
  } catch { /* API absente */ }
  // Fenêtre compagne si le panneau ne s'affiche pas.
  chrome.runtime.sendMessage({ type: 'mia:ensure-panel', windowId, tabId }).catch(() => {});
}

/**
 * Ouvre le panneau (dans le geste de l'utilisateur) et lui confie une demande. La demande porte l'onglet visé :
 * le panneau resté chargé sur un autre onglet de la fenêtre ne la prend pas à la place de celui qui s'ouvre.
 * `pending` peut être une promesse (demande préparée après l'ouverture).
 */
export function askPanel(windowId, pending) {
  if (globalThis.__MIA_REMOTE) return askRemoteChat(pending);
  openSidePanel(windowId);
  return Promise.resolve(pending).then((p) => chrome.storage.session.set({ pending: {
    id: crypto.randomUUID(), ...p, ...(windowId != null ? { windowId } : {}), ...(tabId != null ? { tabId } : {}),
  } }));
}

/**
 * Mia à distance (téléphone) : pas de panneau latéral. La demande est marquée `remote` pour le chat en pleine page que tient
 * le Chrome distant, dans une conversation neuve sauf si elle en désigne une, et le téléphone s'y rend dans le même onglet
 * (« retour » ramène à la page).
 */
async function askRemoteChat(pending) {
  const p = await pending;
  await chrome.storage.session.set({ pending: { id: crypto.randomUUID(), fresh: !p.convId, ...p, remote: true } });
  // Appel exécuté là-bas après l'écriture, dans l'ordre : quitter la page plus tôt pourrait perdre la demande.
  await chrome.storage.session.getBytesInUse('pending').catch(() => {});
  location.assign(chrome.runtime.getURL('sidepanel/sidepanel.html'));
}
