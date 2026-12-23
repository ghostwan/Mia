// Mia à distance — service worker du téléphone : affiche la notification quand Mia a répondu. Le message
// poussé est vide ; le texte est demandé au serveur de Mia, derrière la clé.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => e.waitUntil((async () => {
  let n = null;
  try { const r = await fetch('/__mia/push/last', { credentials: 'same-origin' }); if (r.ok) n = await r.json(); } catch { /* serveur injoignable */ }
  // Chat affiché en ce moment : inutile de déranger.
  const open = await self.clients.matchAll({ type: 'window' });
  if (open.some((c) => c.visibilityState === 'visible' && /\/sidepanel\/sidepanel\.html/.test(c.url))) return;
  await self.registration.showNotification(n?.title || 'Mia a répondu', { body: n?.body || '', icon: '/__mia/icon-192.png', badge: '/__mia/icon-192.png', tag: 'mia-reponse', renotify: true });
})()));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window' });
    const chat = open.find((c) => /\/sidepanel\/sidepanel\.html/.test(c.url)) || open[0];
    if (chat) { await chat.focus(); if (!/\/sidepanel\/sidepanel\.html/.test(chat.url)) await chat.navigate('/sidepanel/sidepanel.html').catch(() => {}); } else await self.clients.openWindow('/sidepanel/sidepanel.html');
  })());
});
