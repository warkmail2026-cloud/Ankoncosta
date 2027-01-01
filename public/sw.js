const CACHE_NAME = 'cwf-push-sw-v3';

// Delegate ALL push, notificationclick, and message deduplication to the
// single unified engine in /push-sw.js so no duplicate notification can ever fire.
importScripts('/push-sw.js');

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key !== CACHE_NAME) {
              return caches.delete(key);
            }
          })
        )
      ),
    ])
  );
});
