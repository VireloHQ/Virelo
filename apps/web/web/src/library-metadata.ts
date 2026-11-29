import { getLocale } from './i18n';
import { emitMetadataChange, libraryMetadataGrant, libraryMetadataGroups, saveLibraryTitleMatches } from './local-library';
import { downloadTitlePoster, exactTitleMatch, searchTitleMetadata, TitleSearchError } from './title-metadata';

export interface LibraryMetadataProgress {
  phase:'queued'|'preparing'|'running'|'rate-limited'|'complete'|'unavailable'|'not-configured';
  checked:number;
  matched:number;
  total:number;
  retryAt?:number;
}
const jobs = new Map<number,{grant:string;controller:AbortController;rescan:boolean}>();
const states = new Map<number,LibraryMetadataProgress>();
const listeners = new Set<()=>void>();
const DAY = 86_400_000;
let queue = Promise.resolve();

export const getLibraryMetadataState = (id:number) => states.get(id);
export function subscribeLibraryMetadata(listener:()=>void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function setState(id:number,value?:LibraryMetadataProgress) {
  if (states.get(id)===value) return;
  if (value) states.set(id,value); else states.delete(id);
  for (const listener of listeners) listener();
}

export function cancelLibraryMetadata(id?:number|null) {
  for (const key of id==null ? new Set([...jobs.keys(),...states.keys()]) : [id]) {
    jobs.get(key)?.controller.abort();
    jobs.delete(key);
    setState(key);
  }
}

export function queueLibraryMetadata(id:number,grant:string) {
  const existing = jobs.get(id);
  if (existing?.grant===grant) { existing.rescan=true; return; }
  cancelLibraryMetadata(id);
  const job = {grant,controller:new AbortController(),rescan:false};
  jobs.set(id,job);
  let progress:LibraryMetadataProgress = {phase:'queued',checked:0,matched:0,total:0};
  setState(id,progress);
  const signal = job.controller.signal;
  const update = (next:Partial<LibraryMetadataProgress>) => {
    if (jobs.get(id)!==job || signal.aborted) return;
    progress = {...progress,...next};
    setState(id,progress);
  };
  const active = async () => !signal.aborted && await libraryMetadataGrant(id)===grant && !signal.aborted;
  const ensureActive = async () => {
    if (!await active()) throw new DOMException('Library metadata consent is no longer active.','AbortError');
  };
  const request = async <T,>(fetchMetadata:()=>Promise<T>):Promise<T> => {
    for (let attempt=0;;attempt++) {
      await ensureActive();
      try { return await fetchMetadata(); }
      catch (error) {
        if (!(error instanceof TitleSearchError) || error.status!==429 || attempt>=2) throw error;
        const delay = error.retryAfter*1000;
        update({phase:'rate-limited',retryAt:Date.now()+delay});
        await pause(delay,signal);
        update({phase:'running',retryAt:undefined});
      }
    }
  };
  const processLibrary = async () => {
    await ensureActive();
    update({phase:'preparing'});
    const groups = await libraryMetadataGroups(id);
    update({phase:'running',total:groups.length});
    const locale = getLocale();
    let changes = 0;
    try {
      for (const {title,videos,saved} of groups) {
        await ensureActive();
        let matched: boolean;
        if (saved && saved.expiresAt>Date.now()) {
          await saveLibraryTitleMatches(id,grant,videos,saved.match,saved.expiresAt);
          matched = Boolean(saved.match);
        } else {
          const results = await request(()=>searchTitleMetadata(title.query,locale,signal));
          const found = exactTitleMatch(title,results);
          const poster = found?.posterPath
            ? await request(()=>downloadTitlePoster(found.posterPath,signal)).catch(error=>{
              if (signal.aborted) throw error;
              return null;
            }) : null;
          const match = found && {title:found.title,year:found.year,overview:found.overview,poster,externalId:`tmdb:${found.kind}:${found.id}`};
          await ensureActive();
          await saveLibraryTitleMatches(id,grant,videos,match,Date.now()+(match?90:7)*DAY);
          matched = Boolean(match);
        }
        if (matched) changes++;
        update({checked:progress.checked+1,matched:progress.matched+Number(matched)});
        if (changes>=5) { emitMetadataChange(true); changes=0; }
      }
    } finally {
      if (changes) emitMetadataChange(true);
    }
  };
  const run = async () => {
    try {
      if (navigator.locks) await navigator.locks.request('virelo-online-title-lookup',{signal},processLibrary);
      else await processLibrary();
      update({phase:'complete',retryAt:undefined});
    } catch (error) {
      if (jobs.get(id)===job) {
        if (signal.aborted || (error as Error)?.name==='AbortError') setState(id);
        else update({phase:error instanceof TitleSearchError && error.notConfigured ? 'not-configured' : 'unavailable',retryAt:undefined});
      }
    } finally {
      if (jobs.get(id)===job) {
        jobs.delete(id);
        if (job.rescan&&!signal.aborted) queueLibraryMetadata(id,grant);
      }
    }
  };
  queue = queue.then(run,run);
}

function pause(ms:number,signal:AbortSignal) {
  return new Promise<void>((resolve,reject)=>{
    signal.throwIfAborted();
    const stopped = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(()=>{ signal.removeEventListener('abort',stopped); resolve(); },ms);
    signal.addEventListener('abort',stopped,{once:true});
  });
}
