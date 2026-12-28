/* Handlers Web Push pour le service worker EMROD (importé via workbox importScripts).
 * Payload attendu : { title, body, url } — envoyé par server/routes/_helpers.ts. */

self.addEventListener('push', (event) => {
  let payload = { title: 'EMROD', body: 'Nouveauté sur la marketplace.', url: '/' };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch (err) {
    // payload texte brut ou corrompu : on garde le titre par défaut
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: payload.url || 'emrod',
      data: { url: payload.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clientList) {
        const url = new URL(client.url);
        if (url.pathname === target && 'focus' in client) return client.focus();
      }
      return self.clients.openWindow(target);
    })()
  );
});
