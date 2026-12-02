// Warcraft II Web — shell service worker (R1).
// Only the shell is precached. The repository contains no game data, and the
// shell cache must never hold MPQ archives, maps, art, audio or video.

const VERSION = 'wc2web-shell-0.2.2-r2-1';
const SHELL = [
  './',
  './index.html',
  './css/shell.css',
  './js/shell.js',
  './js/intake.js',
  './locales/en.json',
  './locales/ru.json',
  './manifest.webmanifest',
  './assets/icon-v2.svg',
  './assets/icon-192-v2.png',
  './assets/icon-512-v2.png',
  './assets/icon-maskable-512-v2.png',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(VERSION)
      .then(cache => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(key => key.startsWith('wc2web-shell-') && key !== VERSION)
        .map(key => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(VERSION).then(cache => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('./index.html')),
    );
    return;
  }

  event.respondWith(caches.match(request).then(hit => hit || fetch(request)));
});
