import { derive, proof } from './accounts';
import { blockSize, createPeer, signaling, type SharedVideo } from './peer';

export type ViewerState =
  | {status:'connecting'|'offline'|'failed'|'pending'}
  | {status:'login'; error?:string}
  | {status:'ready'; videos:SharedVideo[]};

function videoType(extension:string) {
  switch (extension.toLowerCase()) {
    case 'webm': return 'video/webm';
    case 'ogv': case 'ogg': return 'video/ogg';
    case 'mkv': return 'video/x-matroska';
    case 'mov': return 'video/quicktime';
    default: return 'video/mp4';
  }
}

export function join(room:string, update:(state:ViewerState)=>void) {
  const socket = signaling(room);
  const path = '/media/peer/'+crypto.randomUUID()+'/';
  const videos = new Map<number,SharedVideo>();
  const pending = new Map<number,(data:ArrayBuffer|null)=>void>();
  let peer:ReturnType<typeof createPeer>|undefined, dc:RTCDataChannel|undefined;
  let sequence = 0, closed = false, ready = false;
  // A new search or returning from playback can mount many covers at once.
  // Keep a small window of outstanding requests and prioritize video reads.
  const covers:Array<()=>void> = [];
  let inflight = 0;
  function thumbnail(id:number) {
    return new Promise<ArrayBuffer|null>(resolve=>{
      const start = () => {
        inflight++;
        void read(id).then(resolve).finally(()=>{inflight--; covers.shift()?.();});
      };
      if (inflight < 4) start();
      else covers.push(start);
    });
  }
  let password = '';
  const timeout = setTimeout(()=>close('offline'),15_000);
  function close(status?:'offline'|'failed') {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    password = '';
    navigator.serviceWorker?.removeEventListener('message',stream);
    socket.close();
    peer?.close();
    pending.forEach(resolve=>resolve(null));
    pending.clear();
    videos.clear();
    if (status) update({status});
  }
  function read(id:number, offset?:number, length?:number) {
    return new Promise<ArrayBuffer|null>(resolve=>{
      if (!ready || !videos.has(id) || dc?.readyState !== 'open') return resolve(null);
      const request = ++sequence;
      const timer = setTimeout(()=>{ pending.delete(request); resolve(null); },25_000);
      pending.set(request,data=>{clearTimeout(timer);resolve(data);});
      dc.send(JSON.stringify({type:offset === undefined?'thumbnail':'read',request,id,offset,length}));
    });
  }
  async function stream(event:MessageEvent) {
    const port = event.ports[0];
    if (!port || event.data?.type !== 'virelo-peer' || event.source !== navigator.serviceWorker.controller) return;
    const {path:src,offset,length} = event.data;
    const video = videos.get(Number(src.slice(path.length)));
    if (!video || src !== path+video.id) return port.postMessage(null);
    if (offset === undefined) return port.postMessage({size:video.size,mime:videoType(video.container)});
    const data = await read(video.id,offset,length);
    port.postMessage(data,data?[data]:[]);
  }

  const chunks = new Uint8Array(blockSize);
  let bytes = 0;
  async function receive(data:string|ArrayBuffer) {
    if (closed) return;
    if (data instanceof ArrayBuffer) {
      if (!ready || !pending.size || bytes+data.byteLength > blockSize) return close('failed');
      chunks.set(new Uint8Array(data),bytes);
      bytes += data.byteLength;
      return;
    }
    const msg = JSON.parse(data);
    if (msg.type === 'challenge' && password && typeof msg.salt === 'string' && typeof msg.nonce === 'string') {
      const derived = derive(password,msg.salt);
      password = '';
      const signature = await proof(await derived,room+'/'+msg.nonce);
      if (!closed) dc?.send(JSON.stringify({type:'proof',signature}));
    } else if (msg.type === 'denied' || msg.type === 'busy') {
      password = '';
      update({status:'login',error:msg.type === 'denied'?'Username or password is incorrect.':'Authentication is busy. Please try again shortly.'});
    } else if (msg.type === 'video' && !ready) {
      const video = msg.video;
      if (!Number.isSafeInteger(video.id) || !Number.isSafeInteger(video.size) || video.size <= 0 ||
          typeof video.library !== 'string' || typeof video.title !== 'string' || typeof video.container !== 'string' ||
          (video.duration !== null && !Number.isFinite(video.duration))) return close('failed');
      videos.set(video.id,video);
    } else if (msg.type === 'ready' && !ready) {
      ready = true;
      navigator.serviceWorker?.addEventListener('message',stream);
      update({status:'ready',videos:[...videos.values()]});
    } else if (msg.type === 'end') {
      pending.get(msg.request)?.(msg.ok ? chunks.buffer.slice(0,bytes) : null);
      pending.delete(msg.request);
      bytes = 0;
    } else close('failed');
  }

  socket.onclose = socket.onerror = () => close('offline');
  socket.onmessage = ({data}) => {
    if (closed) return;
    const msg = JSON.parse(data);
    if (msg.room === room) {
      clearTimeout(timeout);
      update({status:'login'});
    } else peer?.receive(msg);
  };

  return {
    path, close, thumbnail,
    login(name:string,secret:string) {
      if (closed) return;
      password = secret;
      update({status:'pending'});
      const identify = () => dc?.send(JSON.stringify({type:'login',name}));
      if (dc) return identify();
      try {
        peer = createPeer(socket,'', channel=>{
          dc = channel;
          channel.onmessage = ({data})=>{void receive(data).catch(()=>close('failed'));};
          identify();
        },()=>close(ready?'offline':'failed'));
      } catch { close('failed'); }
    }
  };
}
