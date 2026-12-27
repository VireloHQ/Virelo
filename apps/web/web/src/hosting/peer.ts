export interface Signal {peer:string; sdp?:string; ice?:RTCIceCandidateInit; close?:boolean; ip?:string}
export interface SharedProgress {
  position:number;
  duration:number;
  updatedAt:number;
  completed:boolean;
}
export interface SharedVideo {
  progress?:SharedProgress;
  hideOnHome?:boolean;
  hideInShorts?:boolean;
  addedAt?:number;
  folder?:string;
  folderLabels?:Record<number,string>;
  overview?:string;
  genres?:string;
  id:number; library:string; title:string; duration:number|null; size:number; container:string;
  liked?:boolean; likedAt?:number;
  libraryId:number; width:number|null; height:number|null; kind:string; year:number|null;
  series:string|null; season:number|null; episode:number|null;
}
export const blockSize = 256 * 1024;

export function signaling(room:string, secret?:string) {
  const url = new URL('/api/rtc/'+room, location.origin);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return secret ? new WebSocket(url,secret) : new WebSocket(url);
}

// The viewer initiates negotiation only after submitting the login form.
// Both sides use one ordered, reliable data channel. No camera or microphone.
export function createPeer(socket:WebSocket, peer:string, connected:(dc:RTCDataChannel)=>void, ended:()=>void) {
  const pc = new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]});
  let closed = false;
  let channel:RTCDataChannel|undefined;
  let disconnected:ReturnType<typeof setTimeout>|undefined;
  const timer = setTimeout(close,25_000);
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    clearTimeout(disconnected);
    pc.close();
    ended();
  }
  const send = (data:Partial<Signal>) => {
    if (!closed && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({peer,...data}));
  };
  const bind = (dc:RTCDataChannel) => {
    channel=dc;
    dc.binaryType = 'arraybuffer';
    dc.onclose = dc.onerror = close;
    dc.onopen = () => { clearTimeout(timer); connected(dc); };
  };
  pc.onconnectionstatechange = () => {
    clearTimeout(disconnected);
    if (pc.connectionState === 'disconnected') disconnected=setTimeout(close,5000);
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') close();
  };
  pc.onicecandidate = event => { if (event.candidate?.candidate) send({ice:event.candidate.toJSON()}); };
  async function describe() {
    await pc.setLocalDescription();
    send({sdp:pc.localDescription!.sdp});
  }
  let pending = Promise.resolve();
  if (peer) {
    pc.ondatachannel = event => { pc.ondatachannel = () => close(); bind(event.channel); };
  } else {
    bind(pc.createDataChannel('virelo'));
    pending = describe().catch(close);
  }
  return {
    get connected() { return channel?.readyState==='open'; },
    stop(reason:'stopped'|'expired'='stopped') {
      if (channel?.readyState==='open') {
        channel.send(JSON.stringify({type:reason}));
        channel.close();
        setTimeout(close,500);
      } else close();
    },
    close,
    receive(message:Signal) {
      // ICE can arrive while the SDP is still being applied.
      pending = pending.then(async () => {
        if (closed) return;
        if (message.close) return close();
        if (message.sdp) {
          if (pc.remoteDescription) return close();
          await pc.setRemoteDescription({type:peer?'offer':'answer',sdp:message.sdp});
          if (peer) await describe();
        } else if (message.ice) await pc.addIceCandidate(message.ice);
      }).catch(close);
    }
  };
}

// A playlist may hold 10,000 IDs. Bound the UTF-8 size of each ordered frame
// even if JSON encoding expands a control character to six bytes.
export function* splitCollection(request:number,value:object) {
  const data=JSON.stringify(value);
  const size=8192;
  for (let offset=0;offset<data.length;offset+=size) {
    yield JSON.stringify({type:'collection',request,part:data.slice(offset,offset+size),last:offset+size>=data.length});
  }
}
