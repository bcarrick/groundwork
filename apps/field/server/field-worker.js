// The Vite build injects VERSION and SHELL before publishing this script.
const shellName = 'groundwork-field-shell-' + VERSION;
const speechName = 'groundwork-speech-en-us-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(shellName).then((cache) => cache.addAll(SHELL)));
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('groundwork-field-shell-') && name !== shellName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/field/speech/')) {
    event.respondWith(caches.open(speechName).then(async (cache) => (await cache.match(req)) ?? fetch(req)));
    return;
  }
  if (req.mode === 'navigate' && (url.pathname === '/field' || url.pathname.startsWith('/field/'))) {
    // A committed shell contains matching hashed modules. Use the next installed version on the
    // next closed-and-reopened session so an in-flight visit never loses its module graph.
    event.respondWith(caches.open(shellName).then(async (cache) => (await cache.match('/field/')) ?? fetch(req)));
    return;
  }
  if (url.pathname.startsWith('/assets/') || SHELL.includes(url.pathname)) {
    event.respondWith(caches.open(shellName).then(async (cache) => (await cache.match(req)) ?? fetch(req)));
  }
});
