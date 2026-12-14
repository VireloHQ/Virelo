const blockedKey = 'moderation-blocked';
const disabledCode = 4403;
const unavailable = JSON.stringify({type:'hosting-disabled'});
const noStore = status => new Response(null, {status, headers:{'Cache-Control':'no-store'}});
const encoder = new TextEncoder();

function sharingPaused(env) {
  return env.VIRELO_WEBRTC_PAUSED === '1';
}

function listedRoom(env, room) {
  const list = env.VIRELO_WEBRTC_BLOCKED_ROOMS;
  return !!room && typeof list === 'string' && list.toLowerCase().split(/[\s,]+/).includes(room);
}

// Only the edge Worker can authenticate an operator and forward a moderation request.
async function moderate(request, env, url, room) {
  if (request.method !== 'POST' && request.method !== 'DELETE') return noStore(404);
  const token = env.VIRELO_WEBRTC_MODERATION_TOKEN;
  const presented = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token || !/^[a-f0-9]{64}$/.test(token) || !presented || !env.ROOMS || !env.ROOM_LIMIT) return noStore(404);
  const quota = await env.ROOM_LIMIT.limit({key:'moderation:'+(request.headers.get('CF-Connecting-IP') || 'unknown')});
  if (!quota.success) return noStore(429);
  const key = await crypto.subtle.importKey('raw', encoder.encode('virelo-room-moderation'), {
    name:'HMAC', hash:'SHA-256'
  },false,['sign','verify']);
  const expected = await crypto.subtle.sign('HMAC',key,encoder.encode(token));
  if (!await crypto.subtle.verify('HMAC',key,expected,encoder.encode(presented))) return noStore(404);
  const stub = env.ROOMS.get(env.ROOMS.idFromName(url.origin + '/' + room));
  return stub.fetch('https://room/' + room + '/moderation', {method:request.method});
}

// Publication and negotiation remain ephemeral. Only operator blocks are saved.
export async function signal(request, env) {
  const url = new URL(request.url);
  if (url.search) return noStore(404);
  const review = /^\/api\/rtc\/moderation\/([a-f0-9]{32})$/.exec(url.pathname);
  if (review) return moderate(request,env,url,review[1]);
  const match = /^\/api\/rtc\/(new|[a-f0-9]{32})$/.exec(url.pathname);
  if (!match || request.method !== 'GET') return noStore(404);
  if (request.headers.get('Origin') !== url.origin) return new Response(null, {status:403});
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response(null, {status:426});
  if (sharingPaused(env) || !env.ROOMS || !env.ROOM_LIMIT) return noStore(503);
  const {success} = await env.ROOM_LIMIT.limit({key:request.headers.get('CF-Connecting-IP') || 'unknown'});
  if (!success) return new Response(null, {status:429});
  const host = match[1] === 'new';
  // Only a tab holding the original 256-bit secret can reclaim a room.
  // Never put that secret in the URL, invitation or viewer messages.
  const key = request.headers.get('Sec-WebSocket-Protocol');
  if (host && !/^[a-f0-9]{64}$/.test(key || '')) return new Response(null,{status:400});
  const room = host ? await roomId(key) : match[1];
  // Apply the same restriction to invitations and the host's automatic reconnect.
  if (listedRoom(env,room)) return noStore(404);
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
  constructor(state,env={}) {
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    const [,room,role] = new URL(request.url).pathname.split('/');
    if (role === 'moderation') {
      if (request.method === 'DELETE') {
        await this.state.storage.delete(blockedKey);
        return noStore(204);
      }
      if (request.method !== 'POST') return noStore(404);
      await this.state.storage.put(blockedKey,true);
      this.stopConnections();
      return noStore(204);
    }
    if (request.method !== 'GET') return noStore(404);
    if (await this.state.storage.get(blockedKey)) return noStore(404);
    const host = role === 'host';
    const owner = this.state.getWebSockets('host').find(open);
    if (!host && !owner) return new Response(null, {status:404});
    if (host && owner) owner.close(4000);
    if (!host && this.state.getWebSockets().filter(open).length >= 9) return new Response(null, {status:409});
    const [client, socket] = Object.values(new WebSocketPair());
    const id = host ? 'host' : randomId();
    this.state.acceptWebSocket(socket,[id]);
    socket.serializeAttachment({id,room,remaining:host ? 4096 : 65,ip:request.headers.get('X-Viewer-IP')});
    socket.send(JSON.stringify({room}));
    const headers = host ? {'Sec-WebSocket-Protocol':request.headers.get('Sec-WebSocket-Protocol')} : {};
    return new Response(null,{status:101,webSocket:client,headers});
  }

  stopConnections() {
    for (const socket of this.state.getWebSockets().filter(open)) {
      try { socket.send(unavailable); } catch { /* There may already be a close in flight. */ }
      try { socket.close(disabledCode,'Hosting disabled'); } catch { /* Already closed. */ }
    }
  }

  webSocketMessage(socket, data) {
    const state = socket.deserializeAttachment();
    if (sharingPaused(this.env) || listedRoom(this.env,state.room)) {
      this.stopConnections();
      return;
    }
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
