const CACHE_NAME = 'order-desk-shell-v65';
const SHARE_INBOX = 'od-share-inbox-v1';
const SHARE_PAYLOAD_URL = './share-inbox.json';
const SHELL_ASSETS = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './firebase-config.js', './logic.js', './logic.js?v=54', './tribhuvan-rate-list.csv'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== SHARE_INBOX).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

function isShareTargetPath(pathname) {
  const p = String(pathname || '').replace(/\/+$/, '');
  return p.endsWith('/share-target') || p === '/share-target';
}

async function readShareFileEntries(formData) {
  const parts = [];
  const keys = ['contacts', 'shared_files', 'file', 'files'];
  for (const key of keys) {
    const entries = formData.getAll(key);
    for (const entry of entries) {
      if (!entry) continue;
      if (typeof entry === 'string') {
        if (entry.trim()) parts.push(entry);
        continue;
      }
      if (typeof entry.text === 'function') {
        try {
          const t = await entry.text();
          if (t && String(t).trim()) parts.push(String(t));
        } catch (_) {}
      }
    }
  }
  return parts;
}

async function handleShareTargetPost(request) {
  try {
    const fd = await request.formData();
    const title = String(fd.get('title') || '');
    const text = String(fd.get('text') || '');
    const sharedUrl = String(fd.get('url') || '');
    const fileParts = await readShareFileEntries(fd);
    const payload = {
      title,
      text,
      url: sharedUrl,
      fileText: fileParts.join('\n'),
      receivedAt: Date.now()
    };
    const cache = await caches.open(SHARE_INBOX);
    const payloadReq = new Request(new URL(SHARE_PAYLOAD_URL, self.registration.scope));
    await cache.put(
      payloadReq,
      new Response(JSON.stringify(payload), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      })
    );
  } catch (_) {
    // Still open the desk so the user can paste manually
  }
  return Response.redirect(new URL('./?share_inbox=1', self.registration.scope).href, 303);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  if (req.method === 'POST' && url.origin === self.location.origin && isShareTargetPath(url.pathname)) {
    event.respondWith(handleShareTargetPost(req));
    return;
  }

  if (req.method !== 'GET') return;
  // Let Firebase & external API traffic go directly to the network
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(req))
  );
});
