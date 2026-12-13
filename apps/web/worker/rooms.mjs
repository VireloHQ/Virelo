// One ephemeral room per publication. Only the Worker may allocate a host ID.
// The object retains socket tags and negotiation budgets across hibernation, no database rows.
export async function signal(request, env) {
  const url = new URL(request.url);
  const match = /^\/api\/rtc\/(new|[a-f0-9]{32})$/.exec(url.pathname);
  if (!match || url.search || request.method !== 'GET') return new Response(null, {status:404});
  if (request.headers.get('Origin') !== url.origin) return new Response(null, {status:403});
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response(null, {status:426});
  if (!env.ROOMS || !env.ROOM_LIMIT) return new Response(null, {status:503});
  const {success} = await env.ROOM_LIMIT.limit({key:request.headers.get('CF-Connecting-IP') || 'unknown'});
  if (!success) return new Response(null, {status:429});
  const host = match[1] === 'new';
  // Only a tab holding the original 256-bit secret can reclaim a room.
  // Never put that secret in the URL, invitation or viewer messages.
  const key = request.headers.get('Sec-WebSocket-Protocol');
  if (host && !/^[a-f0-9]{64}$/.test(key || '')) return new Response(null,{status:400});
  const room = host ? await roomId(key) : match[1];
  const stub = env.ROOMS.get(env.ROOMS.idFromName(url.origin + '/' + room));
  const headers = {Upgrade:'websocket'};
  if (host) headers['Sec-WebSocket-Protocol'] = key;
  else {
    const ip=request.headers.get('CF-Connecting-IP');
    if (ip && /^[0-9a-f:.]{2,45}$/i.test(ip)) headers['X-Viewer-IP']=ip;
  }
  return stub.fetch('https://room/' + room + (host ? '/host' : ''), {headers});
}

export async function roomId(key) {
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
  return Array.from(new Uint8Array(hash,0,16),byte=>byte.toString(16).padStart(2,'0')).join('');
}

const randomId = () => crypto.randomUUID().replaceAll('-', '');
const open = socket => socket.readyState === 1;

export class SignalingRoom {
  constructor(state) {
    this.state = state;
  }

  fetch(request) {
    const [,room,role] = new URL(request.url).pathname.split('/');
    const host = role === 'host';
    const owner = this.state.getWebSockets('host').find(open);
    if (!host && !owner) return new Response(null, {status:404});
    if (host && owner) owner.close(4000);
    if (!host && this.state.getWebSockets().filter(open).length >= 9) return new Response(null, {status:409});
    const [client, socket] = Object.values(new WebSocketPair());
    const id = host ? 'host' : randomId();
    this.state.acceptWebSocket(socket,[id]);
    socket.serializeAttachment({id,remaining:host ? 4096 : 65,ip:request.headers.get('X-Viewer-IP')});
    socket.send(JSON.stringify({room}));
    const headers = host ? {'Sec-WebSocket-Protocol':request.headers.get('Sec-WebSocket-Protocol')} : {};
    return new Response(null,{status:101,webSocket:client,headers});
  }

  webSocketMessage(socket, data) {
    const state = socket.deserializeAttachment();
    const host = state.id === 'host';
    if (host && data === 'ping') return socket.send('pong');
    if (typeof data !== 'string' || data.length > 16384 || --state.remaining < 0) return socket.close(1008);
    socket.serializeAttachment(state);
    let message;
    try { message = JSON.parse(data); } catch { return socket.close(1008); }
    const peer = host ? message?.peer : state.id;
    if (typeof peer !== 'string' || !/^[a-f0-9]{32}$/.test(peer)) return socket.close(1008);
    const target = this.state.getWebSockets(host ? peer : 'host').find(open);
    if (!target) return;
    if (host && message.close) return target.close(1000);
    const payload = {peer};
    if (typeof message?.sdp === 'string' && message.sdp.startsWith('v=0') &&
        /^m=application /m.test(message.sdp) && !/^m=(?!application )/m.test(message.sdp)) {
      payload.sdp = message.sdp;
      if (!host && state.ip) payload.ip=state.ip;
    } else if (typeof message?.ice?.candidate === 'string' && message.ice.candidate.startsWith('candidate:') &&
               message.ice.candidate.length <= 1024) {
      payload.ice = {candidate:message.ice.candidate,sdpMLineIndex:0};
    } else return socket.close(1008);
    target.send(JSON.stringify(payload));
  }

  webSocketClose(socket) {
    const {id} = socket.deserializeAttachment();
    if (id === 'host') {
      if (!this.state.getWebSockets('host').some(ws=>ws!==socket && open(ws))) {
        for (const other of this.state.getWebSockets()) if (open(other) && other !== socket) other.close(1000);
      }
    } else {
      this.state.getWebSockets('host').find(open)?.send(JSON.stringify({peer:id,close:true}));
    }
    if (socket.readyState < 3) socket.close(1000);
  }

  webSocketError(socket) { this.webSocketClose(socket); }
}
