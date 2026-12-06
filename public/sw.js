const CACHE_NAME = 'famicash-v4';
const SHARED_RECEIPT_CACHE = 'famicash-shared-receipt-v1';
const SHARED_RECEIPT_KEY = '/shared-receipt-pending';
const APP_SHELL = ['/', '/manifest.json', '/favicon.svg', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key !== SHARED_RECEIPT_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function handleShareReceiptPost(request) {
  try {
    const formData = await request.formData();
    const sharedFile = formData.get('receipt');
    const title = String(formData.get('title') ?? '').slice(0, 140);
    const text = String(formData.get('text') ?? '').slice(0, 500);
    const sharedUrl = String(formData.get('url') ?? '').slice(0, 300);

    if (sharedFile && typeof sharedFile.arrayBuffer === 'function' && sharedFile.size > 0) {
      const cache = await caches.open(SHARED_RECEIPT_CACHE);
      const buffer = await sharedFile.arrayBuffer();
      const headers = new Headers({
        'Content-Type': sharedFile.type || 'application/octet-stream',
        'X-Share-Filename': encodeURIComponent(sharedFile.name || 'comprovante-pix'),
        'X-Share-Title': encodeURIComponent(title),
        'X-Share-Text': encodeURIComponent([text, sharedUrl].filter(Boolean).join(' ')),
      });
      await cache.put(SHARED_RECEIPT_KEY, new Response(buffer, { headers }));
      return Response.redirect('/?shared_receipt=1', 303);
    }
  } catch {
    // Ignore malformed share payloads and redirect back to app root cleanly
  }
  return Response.redirect('/?shared_receipt=0', 303);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (
    request.method === 'POST' &&
    url.origin === self.location.origin &&
    url.pathname === '/share-receipt'
  ) {
    event.respondWith(handleShareReceiptPost(request));
    return;
  }

  if (request.method !== 'GET') return;

  // Ignore external APIs (Supabase, Google Fonts, etc.), PHP API endpoints, and non-http(s) requests
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('/', clone));
          return response;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => cached);

      return cached || fetchPromise;
    })
  );
});
