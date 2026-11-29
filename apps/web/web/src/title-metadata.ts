import type { Locale } from './i18n';

export interface VideoRevision {id:number;size:number;mtime:number}
export interface TitleMatch {title:string;year:number|null;overview:string;poster:Blob|null;externalId:string}
export interface TitleMatchOption extends Omit<TitleMatch,'poster'|'externalId'> {
  id:number;
  kind:'movie'|'tv';
  posterPath:string|null;
  originalTitle?:string;
}

export interface TitleQuery {
  query:string;
  kind:'movie'|'tv';
  year:number|null;
}

const titleKey = (title:string) => title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu,'');
export function exactTitleMatch(title:TitleQuery, options:TitleMatchOption[]) {
  const query = titleKey(title.query);
  if (!query) return null;
  const matches = new Map(options.filter(option=>option.kind===title.kind
    && (title.year===null || option.year===title.year)
    && [option.title,option.originalTitle].some(name=>name && titleKey(name)===query)
  ).map(option=>[option.id,option]));
  return matches.size===1 ? matches.values().next().value! : null;
}

function requestTitleMetadata(path:'search'|'poster', payload:object,signal?:AbortSignal) {
  return fetch('/api/metadata/'+path,{
    method:'POST', headers:{'Content-Type':'application/json'}, cache:'no-store', credentials:'omit',
    body:JSON.stringify(payload), signal
  });
}

export class TitleSearchError extends Error {
  readonly status:number;
  readonly retryAfter:number;
  readonly notConfigured:boolean;
  constructor(response:Response, notConfigured=false) {
    super('Title search failed');
    this.status = response.status;
    this.notConfigured = notConfigured;
    const seconds = response.headers.get('Retry-After');
    this.retryAfter = seconds && /^\d{1,5}$/.test(seconds) ? Math.max(1,Math.min(120,Number(seconds))) : 60;
  }
}

export async function searchTitleMetadata(query:string,locale:Locale,signal:AbortSignal):Promise<TitleMatchOption[]> {
  const response = await requestTitleMetadata('search',{query,locale},signal);
  if (!response.ok) {
    const problem = response.status===503 ? await response.json().catch(()=>null) : null;
    throw new TitleSearchError(response,problem?.error==='not-configured');
  }
  const content = await response.json() as {results?:TitleMatchOption[]};
  if (!Array.isArray(content.results)) throw new TitleSearchError(response);
  return content.results;
}

export async function downloadTitlePoster(path:string|null, signal:AbortSignal) {
  if (!path) return null;
  const response = await requestTitleMetadata('poster',{path},signal);
  if (response.status===429) throw new TitleSearchError(response);
  return response.ok ? await response.blob() : null;
}
