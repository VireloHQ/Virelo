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

export function streamFragments(options:BrowserStreamOptions,reader:FragmentReader):string {
  if (options.signal.aborted) {
    reader.cancel();
    throw new DOMException('Playback preparation cancelled.', 'AbortError');
  }
  const start=fragmentStart(options);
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
    const done = () => { clearTimeout(timer); options.signal.removeEventListener('abort', done); resolve(); };
    const timer = setTimeout(done, 150); options.signal.addEventListener('abort', done, { once: true });
  });
  const seek = () => {
    if (disposed || redirected || !element || element.currentSrc !== url || !buffer?.buffered.length) return;
    const position = element.currentTime;
    for (let i = 0; i < buffer.buffered.length; i++)
      if (position >= buffer.buffered.start(i) - .3 && position <= buffer.buffered.end(i) + .3) return;
    if (Math.abs(position-options.position)<.3 && buffer.buffered.start(0)<=start+.3) return;
    redirected = true; options.onSeek(position);
  };
  const cancel = () => {
    if (disposed) return; disposed = true;
    source.removeEventListener('sourceopen', opened);
    source.removeEventListener('sourceclose', cancel);
    element?.removeEventListener('seeking', seek);
    options.signal.removeEventListener('abort', cancel);
    if (managedElement) managedElement.disableRemotePlayback=!!previousRemote;
    reader.cancel();
    URL.revokeObjectURL(url);
  };
  const run = async () => {
    source.duration = options.duration;
    element = options.getElement(); element?.addEventListener('seeking', seek);
    while (!disposed && !options.signal.aborted) {
      if (managed && !managed.streaming) {
        await wait();
        continue;
      }
      const {mime,chunks,through,done}=await reader.read();
      if (disposed || options.signal.aborted) return;
      if (!buffer) {
        if (!Source.isTypeSupported(mime)) throw new Error('This browser cannot stream the converted format.');
        buffer=source.addSourceBuffer(mime);
        buffer.timestampOffset=start;
      }
      for (const chunk of chunks) await update(()=>buffer!.appendBuffer(chunk));
      const position = element?.currentTime ?? start;
      if (position > start + 14 && buffer.buffered.length && buffer.buffered.start(0) < position - 14)
        await update(() => buffer!.remove(0, position - 12));
      if (done) {
        if (source.readyState === 'open' && !buffer.updating) source.endOfStream();
        return;
      }
      // Bound conversion work and decoded buffering while paused or viewing a long file.
      while (!disposed && !options.signal.aborted && start + through - (element?.currentTime ?? start) > 12) await wait();
    }
  };
  const opened = () => { void run().catch(reason => {
    try { if (!disposed && !options.signal.aborted) options.onError(reason instanceof Error ? reason : new Error('Converted playback failed.')); }
    finally { cancel(); }
  }); };
  options.signal.addEventListener('abort', cancel, { once: true });
  source.addEventListener('sourceopen', opened, { once: true });
  source.addEventListener('sourceclose', cancel, { once: true });
  return url;
}
