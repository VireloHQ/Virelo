export interface Signal {peer:string; sdp?:string; ice?:RTCIceCandidateInit; close?:boolean}
export interface SharedVideo {
  id:number; library:string; title:string; duration:number|null; size:number; container:string;
}
export const blockSize = 256 * 1024;

export function signaling(room:string) {
  const url = new URL('/api/rtc/'+room, location.origin);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return new WebSocket(url);
}

// The viewer initiates negotiation only after submitting the login form.
// Both sides use one ordered, reliable data channel. No camera or microphone.
export function createPeer(socket:WebSocket, peer:string, connected:(dc:RTCDataChannel)=>void, ended:()=>void) {
  const pc = new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]});
  let closed = false;
  const timer = setTimeout(close,25_000);
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    pc.close();
    ended();
  }
  const send = (data:Partial<Signal>) => {
    if (!closed && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({peer,...data}));
  };
  const bind = (dc:RTCDataChannel) => {
    dc.binaryType = 'arraybuffer';
    dc.onclose = dc.onerror = close;
    dc.onopen = () => { clearTimeout(timer); connected(dc); };
  };
  pc.onconnectionstatechange = () => {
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
