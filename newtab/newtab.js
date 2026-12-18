// Nouvel onglet (⌘T / Ctrl+T) : Mia en pleine page, ou la page Nouvel onglet de Chrome si le réglage
// « Ouvrir Mia dans chaque nouvel onglet » est décoché (Chrome ne permet pas de retirer le remplacement à chaud).
chrome.storage.local.get('settings').then(({ settings }) => {
  if (settings?.newTab === false) chrome.tabs.update({ url: 'chrome://new-tab-page' });
  else location.replace(chrome.runtime.getURL('sidepanel/sidepanel.html'));
});
