const CACHE_NAME = 'virelo-web-shell-public-1';

function responseKind(request, url) {
  if (/^\/(?:api|hls|audio|playback|media)(?:\/|$)/.test(url.pathname)) return null;
  if (url.pathname === '/assets' || url.pathname.startsWith('/assets/')) {
    if (/\.m?js$/i.test(url.pathname)) return 'script';
    if (/\.css$/i.test(url.pathname)) return 'style';
    if (/\.(?:woff2?|ttf|otf)$/i.test(url.pathname)) return 'font';
    if (/\.wasm$/i.test(url.pathname)) return 'wasm';
    if (/\.wasm\.gz$/i.test(url.pathname)) return 'compressed-wasm';
    if (/\.(?:png|jpe?g|webp|avif|gif|svg|ico)$/i.test(url.pathname)) return 'image';
    return null;
  }
  if (url.pathname === '/manifest.webmanifest') return 'manifest';
  if (/^\/(?:favicon-\d+|virelo-icon(?:-\d+)?)\.(?:png|webp)$/.test(url.pathname)) return 'image';
  if (url.pathname === '/' || url.pathname === '/index.html'
    || (request.mode === 'navigate' && !/\.[^/]+$/.test(url.pathname))) return 'document';
  return null;
}

function validResponse(response, kind) {
  if (!response || response.status !== 200 || response.headers.has('Content-Range')) return false;
  const mime = (response.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  switch (kind) {
    case 'script': return /^(?:text|application)\/(?:javascript|ecmascript|x-javascript)$/.test(mime);
    case 'style': return mime === 'text/css';
    case 'font': return mime.startsWith('font/') || ['application/font-woff', 'application/octet-stream'].includes(mime);
    case 'wasm': return mime === 'application/wasm';
    case 'compressed-wasm': return ['application/gzip', 'application/x-gzip', 'application/octet-stream', 'application/wasm'].includes(mime);
    case 'image': return mime.startsWith('image/');
    case 'manifest': return ['application/manifest+json', 'application/json'].includes(mime);
    case 'document': return mime === 'text/html';
    default: return false;
  }
}

function cacheKey(request, url, kind) {
  // Keep a bounded shell, but retain exact hashed assets for still-open builds.
  if (kind === 'document') {
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (/^\/(?:ja|zh-CN|ko|ru)(?:\/setup)?$/.test(path) || path === '/setup') return path;
    return path === '/app' || path.startsWith('/app/') ? '/app' : '/';
  }
  if ((kind === 'script' || kind === 'style') && url.searchParams.has('virelo-retry')) {
    const key = new URL(url);
    key.search = key.search.slice(1).split('&').filter((part) => !new URLSearchParams(part).has('virelo-retry')).join('&');
    return new Request(key.href, request);
  }
  return request;
}

async function readCached(key, kind) {
  try {
    const response = await (await caches.open(CACHE_NAME)).match(key);
    return validResponse(response, kind) ? response : null;
  } catch {
    return null;
  }
}

async function writeCached(key, response) {
  try {
    await (await caches.open(CACHE_NAME)).put(key, response);
  } catch {
    // Storage may be unavailable or full; never evict a live build to make room.
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all(['/', '/app', '/manifest.webmanifest?v=ribbon-1', '/favicon-32.png?v=ribbon-1', '/virelo-icon-192.png?v=ribbon-1'].map(async (path) => {
      try {
        const response = await fetch(path, { cache: 'no-cache' });
        const kind = path === '/' || path === '/app' ? 'document' : responseKind({}, new URL(path, self.location.origin));
        if (validResponse(response, kind)) await writeCached(path, response);
      } catch {
        // An offline update must not discard the previously cached shell.
      }
    }))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  // Other caches and old hashed modules may still belong to open tabs.
  event.waitUntil(self.clients.claim());
});

// The URL is private to the requesting tab. Never fetch or cache peer media.
// Each pull requests at most one block, so seeking doesn't queue a whole movie.
function peerRequest(client, path, offset, length) {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(() => { port1.close(); reject(); }, 30000);
    port1.onmessage = ({data}) => {
      clearTimeout(timer);
      port1.close();
      if (data) resolve(data);
      else reject();
    };
    client.postMessage({type:'virelo-peer', path, offset, length}, [port2]);
  });
}

function peerRange(range, size) {
  if (!range) return [0, size-1];
  const parts = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!parts || (!parts[1] && !parts[2])) return;
  const start = parts[1] ? Number(parts[1]) : Math.max(0, size-Number(parts[2]));
  const end = parts[1] && parts[2] ? Math.min(size-1, Number(parts[2])) : size-1;
  if (start <= end) return [start,end];
}

async function peerResponse(event, path) {
  const client = event.clientId && await self.clients.get(event.clientId);
  if (!client || event.request.destination !== 'video') return Response.error();
  const {size, mime} = await peerRequest(client,path);
  const range = event.request.headers.get('Range');
  const bounds = peerRange(range,size);
  if (!bounds) return new Response(null,{status:416, headers:{'Content-Range':'bytes */'+size}});
  const [start,end] = bounds;
  const headers = {
    'Content-Type':mime, 'Content-Length':String(end-start+1), 'Accept-Ranges':'bytes',
    'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'
  };
  if (range) headers['Content-Range'] = 'bytes '+start+'-'+end+'/'+size;
  let cursor = start, cancelled = false;
  const stream = new ReadableStream({
    async pull(controller) {
      const length = Math.min(256*1024,end-cursor+1);
      const data = await peerRequest(client,path,cursor,length);
      if (cancelled) return;
      if (data.byteLength !== length) return controller.error();
      controller.enqueue(new Uint8Array(data));
      cursor += length;
      if (cursor > end) controller.close();
    },
    cancel() { cancelled = true; }
  });
  return new Response(stream,{status:range ? 206 : 200, headers});
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin === self.location.origin && url.pathname.startsWith('/media/peer/')) {
    event.respondWith(peerResponse(event,url.pathname).catch(()=>Response.error()));
    return;
  }

  if (
    request.method !== 'GET'
    || url.origin !== self.location.origin
    || request.destination === 'video'
    || request.destination === 'audio'
    || request.headers.has('Range')
  ) return;

  const kind = responseKind(request, url);
  if (!kind) return;
  const key = cacheKey(request, url, kind);
  const result = (async () => {
    let response;
    try {
      response = await fetch(request);
      if (validResponse(response, kind)) return { response, cacheResponse: response.clone() };
    } catch {
      // Network failures and invalid deployment responses use the same fallback.
    }
    const cached = await readCached(key, kind);
    return { response: cached || (response && !response.ok ? response : Response.error()) };
  })();
  event.respondWith(result.then(({ response }) => response));
  event.waitUntil(result.then(({ cacheResponse }) => cacheResponse && writeCached(key, cacheResponse)));
});
