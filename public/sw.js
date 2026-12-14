const CACHE_NAME = 'madrid-navidad-v1';

const PRECACHE_PATHS = [
  './',
  './index.html',
  './manifest.json',
  './images/infografia.png',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './audio/01_botanico.mp3',
  './audio/02_palacio_jardines.mp3',
  './audio/03_navidad_centro.mp3',
  './audio/04_retiro_alcala.mp3',
];

function resolveScopedUrl(relPath) {
  return new URL(relPath, self.registration.scope).href;
}

async function cacheIfOk(cache, url) {
  try {
    const response = await fetch(url, { cache: 'no-cache' });
    if (response && response.ok && response.status === 200) {
      await cache.put(url, response.clone());
      return response;
    }
  } catch {
    // Ignore individual precache failures so installation stays resilient
  }
  return null;
}

function extractBundledAssets(htmlText) {
  const found = new Set();
  const attrRegex = /(?:src|href)=["'](\.?\/?assets\/[^"']+)["']/g;
  let match;
  while ((match = attrRegex.exec(htmlText)) !== null) {
    const raw = match[1];
    const normalized = raw.startsWith('./') || raw.startsWith('/') ? raw : `./${raw}`;
    found.add(resolveScopedUrl(normalized));
  }
  return Array.from(found);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const urls = PRECACHE_PATHS.map(resolveScopedUrl);

      await Promise.allSettled(urls.map((url) => cacheIfOk(cache, url)));

      // Also discover and precache Vite hashed JS/CSS bundles referenced by index.html
      try {
        const indexResp = await cache.match(resolveScopedUrl('./index.html'));
        if (indexResp) {
          const htmlText = await indexResp.clone().text();
          const assetUrls = extractBundledAssets(htmlText);
          if (assetUrls.length > 0) {
            await Promise.allSettled(assetUrls.map((url) => cacheIfOk(cache, url)));
          }
        }
      } catch {
        // Non-fatal
      }

      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

async function handleRangeRequest(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request.url, { ignoreVary: true });

  if (!cached) {
    // Pass through to network without caching 206 Partial Content
    return fetch(request);
  }

  const rangeHeader = request.headers.get('range') || '';
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  const fullBuffer = await cached.arrayBuffer();
  const total = fullBuffer.byteLength;

  if (!match || total === 0) {
    return new Response(fullBuffer, {
      status: 200,
      headers: {
        'Content-Type': cached.headers.get('Content-Type') || 'audio/mpeg',
        'Content-Length': String(total),
        'Accept-Ranges': 'bytes',
      },
    });
  }

  let start;
  let end;

  if (match[1] === '' && match[2] !== '') {
    const suffixLength = Number.parseInt(match[2], 10);
    start = Math.max(0, total - suffixLength);
    end = total - 1;
  } else {
    start = Number.parseInt(match[1], 10);
    end = match[2] !== '' ? Math.min(Number.parseInt(match[2], 10), total - 1) : total - 1;
  }

  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
    return new Response(null, {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: {
        'Content-Range': `bytes */${total}`,
      },
    });
  }

  const sliced = fullBuffer.slice(start, end + 1);
  const headers = new Headers();
  headers.set('Content-Type', cached.headers.get('Content-Type') || 'audio/mpeg');
  headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
  headers.set('Content-Length', String(sliced.byteLength));
  headers.set('Accept-Ranges', 'bytes');

  return new Response(sliced, {
    status: 206,
    statusText: 'Partial Content',
    headers,
  });
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreVary: true });
  if (cached) return cached;

  const response = await fetch(request);
  if (response && response.ok && response.status === 200) {
    await cache.put(request, response.clone());
  }
  return response;
}

async function networkFirst(request, isNavigation) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.status === 200) {
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request, { ignoreVary: true });
    if (cached) return cached;

    if (isNavigation) {
      const indexFallback =
        (await cache.match(resolveScopedUrl('./index.html'))) ||
        (await cache.match(resolveScopedUrl('./')));
      if (indexFallback) return indexFallback;
    }

    return new Response('', { status: 503, statusText: 'Offline' });
  }
}

async function staleWhileRevalidateSilent(request, event) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const networkPromise = fetch(request)
    .then((response) => {
      if (response && (response.status === 200 || response.type === 'opaque')) {
        return cache.put(request, response.clone()).then(() => response);
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(networkPromise);
    return cached;
  }

  const networkResp = await networkPromise;
  return networkResp || new Response('', { status: 204 });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  if (request.headers.has('range')) {
    event.respondWith(handleRangeRequest(request));
    return;
  }

  const url = new URL(request.url);

  // Cross-origin (e.g., Google Fonts): silent Stale-While-Revalidate
  if (url.origin !== self.location.origin) {
    event.respondWith(staleWhileRevalidateSilent(request, event));
    return;
  }

  const scopePathname = new URL(self.registration.scope).pathname;
  const relPath = url.pathname.startsWith(scopePathname)
    ? url.pathname.slice(scopePathname.length)
    : url.pathname.replace(/^\//, '');

  const isStaticAsset =
    relPath.startsWith('images/') ||
    relPath.startsWith('icons/') ||
    relPath.startsWith('assets/') ||
    relPath.startsWith('audio/');

  if (isStaticAsset) {
    event.respondWith(cacheFirst(request));
    return;
  }

  const isNavigation = request.mode === 'navigate';
  event.respondWith(networkFirst(request, isNavigation));
});
