// Schönes Schrubben ist nach /schlieplich/ umgezogen: alten Cache löschen und Service Worker abmelden.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) await caches.delete(k);
    await self.registration.unregister();
    for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate('https://fxnthrn.github.io/schlieplich/#clean');
  })());
});
// Alte Push-Abos zeigen Meldungen weiterhin an und öffnen die neue App
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || 'Schlieplich', { body: d.body || '', icon: 'icons/icon-192.png', data: { url: d.url } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(clients.openWindow(e.notification.data?.url || 'https://fxnthrn.github.io/schlieplich/#clean'));
});
