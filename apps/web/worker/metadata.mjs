const SEARCH = '/api/metadata/search';
const POSTER = '/api/metadata/poster';
const LOCALES = new Map([['en','en-US'],['ja','ja-JP'],['zh-CN','zh-CN'],['ko','ko-KR'],['ru','ru-RU']]);
const POSTER_PATH = /^\/[A-Za-z0-9_-]{1,100}\.(?:jpe?g|png|webp)$/i;
const IMAGE_TYPES = new Set(['image/jpeg','image/png','image/webp']);
const BASE_HEADERS = { 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', 'X-Robots-Tag':'noindex' };
const fail = (status, error, extra) => Response.json({error},{status,headers:{...BASE_HEADERS,...extra}});
const limited = (seconds = '60') => fail(429,'rate-limited',{'Retry-After':seconds});

async function readLimited(stream, max) {
  if (!stream) throw new Error('Missing body');
  const reader = stream.getReader(), chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const {value,done} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > max) { await reader.cancel(); throw new Error('Body limit'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return new Blob(chunks);
}

function normalize(result) {
  if (!result || result.adult === true || !Number.isSafeInteger(result.id) || result.id < 1) return null;
  const kind = result.media_type;
  if (kind !== 'movie' && kind !== 'tv') return null;
  const label = kind === 'movie' ? result.title : result.name;
  const original = kind === 'movie' ? result.original_title : result.original_name;
  if (typeof label !== 'string' || !label.trim()) return null;
  const date = kind === 'movie' ? result.release_date : result.first_air_date;
  return {
    id:result.id, kind, title:label.trim().slice(0,256),
    ...(typeof original==='string' && original.trim() ? {originalTitle:original.trim().slice(0,256)} : {}),
    year:typeof date==='string' && /^\d{4}-/.test(date) ? Number(date.slice(0,4)) || null : null,
    overview:typeof result.overview==='string' ? result.overview.trim().slice(0,1800) : '',
    posterPath:typeof result.poster_path==='string' && POSTER_PATH.test(result.poster_path) ? result.poster_path : null
  };
}

import { signal } from './rooms.mjs';
export { SignalingRoom } from './rooms.mjs';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/rtc/')) return signal(request,env);
    if (!url.pathname.startsWith('/api/metadata/')) return env.ASSETS.fetch(request);
    if (url.pathname !== SEARCH && url.pathname !== POSTER) return fail(404,'not-found');
    if (request.method !== 'POST') return fail(405,'method',{'Allow':'POST'});
    if (request.headers.get('Origin') !== url.origin) return fail(403,'origin');
    if (url.search || request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
      return fail(400,'invalid');
    const token = env.TMDB_READ_TOKEN?.trim();
    if (!token || !env.METADATA_CLIENT_LIMIT || !env.METADATA_LOCATION_LIMIT) return fail(503,'not-configured');
    let input;
    try { input = JSON.parse(await (await readLimited(request.body,1024)).text()); }
    catch { return fail(400,'invalid'); }
    if (!input || typeof input !== 'object' || Array.isArray(input)) return fail(400,'invalid');

    const isSearch = url.pathname === SEARCH;
    const query = typeof input.query === 'string' ? input.query.trim() : '';
    if (isSearch) {
      if (Object.keys(input).length !== 2 || !LOCALES.has(input.locale) ||
        query.length < 2 || query.length > 100 || /[\u0000-\u001f\u007f]/.test(query)) return fail(400,'invalid');
    } else if (Object.keys(input).length !== 1 || typeof input.path !== 'string' || !POSTER_PATH.test(input.path)) {
      return fail(400,'invalid');
    }
    try {
      const client = request.headers.get('CF-Connecting-IP') || 'unknown';
      const clientLimit = await env.METADATA_CLIENT_LIMIT.limit({key:client});
      if (!clientLimit.success) return limited();
      if (!(await env.METADATA_LOCATION_LIMIT.limit({key:'tmdb'})).success) return limited();
      const destination = isSearch
        ? new URL('https://api.themoviedb.org/3/search/multi')
        : new URL('https://image.tmdb.org/t/p/w342'+input.path);
      if (isSearch) destination.search = new URLSearchParams({query,language:LOCALES.get(input.locale),include_adult:'false'}).toString();
      const response = await fetch(destination,{
        headers:isSearch ? {Authorization:`Bearer ${token}`,Accept:'application/json','User-Agent':'Virelo Web (https://app.virelo.dev)'} : {'User-Agent':'Virelo Web (https://app.virelo.dev)'},
        // Workers only implement manual/follow; the non-2xx check rejects redirects without forwarding credentials.
        redirect:'manual', cache:'no-store', signal:AbortSignal.timeout(8000)
      });
      if (response.status === 429) {
        await response.body?.cancel();
        const retry = response.headers.get('Retry-After');
        return limited(retry && /^\d{1,5}$/.test(retry) ? retry : undefined);
      }
      if (!response.ok) { await response.body?.cancel(); return fail(502,'provider'); }
      if (isSearch) {
        const payload = JSON.parse(await (await readLimited(response.body,256*1024)).text());
        if (!Array.isArray(payload?.results)) return fail(502,'provider');
        const results = payload.results.map(normalize).filter(Boolean).slice(0,10);
        return Response.json({results},{headers:BASE_HEADERS});
      }
      const type = response.headers.get('Content-Type')?.split(';')[0].toLowerCase();
      if (!IMAGE_TYPES.has(type)) { await response.body?.cancel(); return fail(502,'provider'); }
      return new Response(await readLimited(response.body,1024*1024),{headers:{...BASE_HEADERS,'Content-Type':type}});
    } catch { return fail(502,'provider'); }
  }
};
