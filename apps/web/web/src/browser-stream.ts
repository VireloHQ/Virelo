import { AppendOnlyStreamTarget, Mp4OutputFormat, Output, type Conversion } from 'mediabunny';

export interface BrowserStreamOptions {
  position: number;
  duration: number;
  signal: AbortSignal;
  getElement: () => HTMLMediaElement | null;
  onError: (error: Error) => void;
  onSeek: (position: number) => void;
}
type PreparedConversion = { conversion: Conversion; dispose: () => void };

export type Fragment = {
  mime:string;
  chunks:Uint8Array<ArrayBuffer>[];
  through:number;
  done:boolean;
};

export interface FragmentReader {
  read:()=>Promise<Fragment>;
  cancel:()=>void;
}

// Both local playback and WebRTC use the same incremental encoder. No
// converted video is written to disk or materialized as a complete file.
export async function conversionReader(start:number,
  configure:(output:Output,start:number)=>Promise<PreparedConversion>):Promise<FragmentReader> {
  const chunks:Uint8Array<ArrayBuffer>[]=[];
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 1 }),
    target: new AppendOnlyStreamTarget(new WritableStream({ write: data => { chunks.push(new Uint8Array(data)); } }))
  });
  const prepared = await configure(output, start);
  const { conversion } = prepared;
  let through=0, released=false;
  const release=()=>{
    if (!released) {
      released=true;
      prepared.dispose();
    }
  };
  const mime=output.getMimeType();
  void mime.catch(()=>{});
  return {
    async read() {
      through+=2;
      await conversion.execute({until:through});
      const result={mime:await mime,chunks:chunks.splice(0),through,done:conversion.state==='done'};
      if (result.done) release();
      return result;
    },
    cancel() {
      chunks.length=0;
      if (!released) void conversion.cancel().catch(()=>{}).finally(release);
    }
  };
}

export function fragmentStart(options:BrowserStreamOptions) {
  return Math.max(0,Math.min(Math.floor(options.position),Math.max(0,Math.floor(options.duration-1))));
}

export async function streamBrowserConversion(options: BrowserStreamOptions,
  configure: (output: Output, start: number) => Promise<PreparedConversion>): Promise<string> {
  if (options.signal.aborted) throw new DOMException('Playback preparation cancelled.', 'AbortError');
  const reader=await conversionReader(fragmentStart(options),configure);
  return streamFragments(options,reader);
}

export function mediaSourceType() {
  // Some mobile browsers only provide the managed variant.
  const environment=globalThis as typeof globalThis & {ManagedMediaSource?:typeof MediaSource};
  return environment.MediaSource ?? environment.ManagedMediaSource;
}

export function streamFragments(options:BrowserStreamOptions,input:FragmentReader | ((start:number)=>FragmentReader)):string {
  let start=fragmentStart(options);
  let reader=typeof input==='function' ? input(start) : input;
  if (options.signal.aborted) {
    reader.cancel();
    throw new DOMException('Playback preparation cancelled.', 'AbortError');
  }
  const Source=mediaSourceType();
  if (!Source) {
    reader.cancel();
    throw new Error('Video playback requires a browser with MediaSource support.');
  }
  const source=new Source();
  const managed='streaming' in source ? source as MediaSource & {streaming:boolean} : null;
  const managedElement=managed && options.getElement();
  const previousRemote=managedElement?.disableRemotePlayback;
  if (managedElement) managedElement.disableRemotePlayback=true;
  const url=URL.createObjectURL(source);
  let buffer: SourceBuffer | null = null, element: HTMLMediaElement | null = null;
  let redirected = false, disposed = false;
  let seekTimer: ReturnType<typeof setTimeout> | undefined;
  let wake: (()=>void) | undefined;
  let resetting=false;
  let pumping=Promise.resolve();

  const update = (operation: () => void) => new Promise<void>((resolve, reject) => {
    if (!buffer || options.signal.aborted) { reject(new DOMException('Playback preparation cancelled.', 'AbortError')); return; }
    const cleanup = () => { buffer?.removeEventListener('updateend', done); buffer?.removeEventListener('error', failed); options.signal.removeEventListener('abort', failed); };
    const done = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(new Error(options.signal.aborted ? 'Playback preparation cancelled.' : 'Converted playback could not be buffered.')); };
    buffer.addEventListener('updateend', done, { once: true }); buffer.addEventListener('error', failed, { once: true });
    options.signal.addEventListener('abort', failed, { once: true });
    try { operation(); } catch (error) { cleanup(); reject(error); }
  });
  const wait = () => new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); wake=undefined; resolve(); };
    const timer = setTimeout(done, 150);
    wake=done;
  });
  function hasPosition(position:number) {
    if (!buffer || resetting) return false;
    const ranges=buffer.buffered;
    for (let i=0;i<ranges.length;i++)
      if (position>=ranges.start(i) && position<ranges.end(i)) return true;
    // The first timestamp can be a fraction later than the requested start.
    return position>=start && position<start+1 && (!ranges.length || ranges.start(0)<=start+.3);
  }
  const seek = () => {
    if (disposed || redirected || !element || element.currentSrc !== url || !buffer) return;
    const position = element.currentTime;
    if (typeof input==='function') {
      clearTimeout(seekTimer);
      seekTimer=undefined;
      // A jump within the same rendition only needs a new reader. Keep the
      // element and its clock attached, even during a burst of skip clicks.
      if (hasPosition(position)) { wake?.(); return; }
      seekTimer=setTimeout(()=>{
        seekTimer=undefined;
        wake?.();
        if (disposed || !element || element.currentSrc!==url || hasPosition(element.currentTime)) return;
        resetting=true;
        start=fragmentStart({...options,position:element.currentTime});
        reader.cancel();
        reader=input(start);
        startPump(reader);
      },80);
      return;
    }
    if (!buffer.buffered.length) return;
    for (let i = 0; i < buffer.buffered.length; i++)
      if (position >= buffer.buffered.start(i) - .3 && position <= buffer.buffered.end(i) + .3) return;
    if (Math.abs(position-options.position)<.3 && buffer.buffered.start(0)<=start+.3) return;
    redirected = true; options.onSeek(position);
  };
  const cancel = () => {
    if (disposed) return; disposed = true;
    clearTimeout(seekTimer);
    wake?.();
    source.removeEventListener('sourceopen', opened);
    source.removeEventListener('sourceclose', cancel);
    element?.removeEventListener('seeking', seek);
    options.signal.removeEventListener('abort', cancel);
    if (managedElement) managedElement.disableRemotePlayback=!!previousRemote;
    reader.cancel();
    URL.revokeObjectURL(url);
  };
  const run = async (active:FragmentReader) => {
    const current=()=>!disposed && !options.signal.aborted && active===reader;
    if (!current()) return;
    if (!buffer) {
      source.duration = options.duration;
      element = options.getElement(); element?.addEventListener('seeking', seek);
    } else {
      try {
        // Serialize with any previous append. Removing the old window also
        // reopens an ended source, so abort can reset a partial MP4 segment.
        await update(()=>buffer!.remove(0,Infinity));
        if (!current()) return;
        buffer.abort();
        buffer.timestampOffset=start;
        resetting=false;
      } catch {
        // Some managed sources cannot reset in place. Reattach at the latest
        // position without changing the viewer's quality selection.
        if (current() && element) options.onSeek(element.currentTime);
        return;
      }
    }
    while (current()) {
      // Don't pull old fragments while the user drags beyond this window.
      if (seekTimer!==undefined || (managed && !managed.streaming)) {
        await wait();
        continue;
      }
      const {mime,chunks,through,done}=await active.read();
      if (!current()) return;
      if (!buffer) {
        if (!Source.isTypeSupported(mime)) throw new Error('This browser cannot stream the converted format.');
        buffer=source.addSourceBuffer(mime);
        buffer.timestampOffset=start;
      }
      for (const chunk of chunks) {
        await update(()=>buffer!.appendBuffer(chunk));
        if (!current()) return;
      }
      const position = element?.currentTime ?? start;
      if (seekTimer===undefined && position > start + 14 && buffer.buffered.length && buffer.buffered.start(0) < position - 14)
        await update(() => buffer!.remove(0, position - 12));
      if (!current()) return;
      if (done) {
        if (source.readyState === 'open' && !buffer.updating) source.endOfStream();
        return;
      }
      // The media clock stays at zero until the first fragments supply metadata.
      // Count only the converted time ahead of this window, never the skipped prefix.
      while (current() && start + through - Math.max(start, element?.currentTime ?? start) > 12) await wait();
    }
  };
  function startPump(active:FragmentReader) {
    pumping=pumping.then(()=>run(active)).catch(reason=>{
      if (disposed || options.signal.aborted || active!==reader) return;
      try { options.onError(reason instanceof Error ? reason : new Error('Converted playback failed.')); }
      finally { cancel(); }
    });
  }
  const opened = () => startPump(reader);
  options.signal.addEventListener('abort', cancel, { once: true });
  source.addEventListener('sourceopen', opened, { once: true });
  source.addEventListener('sourceclose', cancel, { once: true });
  return url;
}
