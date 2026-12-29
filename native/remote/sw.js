// Mia à distance — service worker du téléphone : page de réveil quand la machine dort, et notification quand Mia
// a répondu (le message poussé est vide ; le texte est demandé au serveur de Mia, derrière la clé).
const WAKE = '/__mia/wake.html';
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open('mia-reveil').then((c) => c.add(new Request(WAKE, { cache: 'reload' }))));
});
// Ouverture d'une page : si ce n'est pas Mia qui répond (Codespace endormi, serveur arrêté), page de réveil.
// Une redirection hors de Mia aussi : GitHub y demande une connexion, mais répond 404 si la machine dort. La page de
// réveil y va elle-même (« ?connexion ») une fois la machine prête ; « ?sans-reveil » laisse tout passer.
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.mode !== 'navigate' || e.request.destination !== 'document' || e.request.method !== 'GET' || u.searchParams.has('sans-reveil')) return;
  e.respondWith((async () => {
    let timer; let res;
    try { res = await Promise.race([fetch(e.request), new Promise((_, no) => { timer = setTimeout(() => no(new Error('trop long')), 15000); })]); } catch { /* injoignable */ }
    clearTimeout(timer);
    if (res && (res.ok || res.headers.has('x-mia'))) return res;
    if (res?.type === 'opaqueredirect' && (u.searchParams.has('connexion') || u.searchParams.has('k') || u.pathname === '/')) return res;
    return await caches.match(WAKE) || res || Response.error();
  })());
});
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
