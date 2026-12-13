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
  const room = host ? randomId() : match[1];
  const stub = env.ROOMS.get(env.ROOMS.idFromName(url.origin + '/' + room));
  return stub.fetch('https://room/' + room + (host ? '/host' : ''), {headers:{Upgrade:'websocket'}});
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
    if (host && owner || this.state.getWebSockets().length >= 9) return new Response(null, {status:409});
    const [client, socket] = Object.values(new WebSocketPair());
    const id = host ? 'host' : randomId();
    this.state.acceptWebSocket(socket,[id]);
    socket.serializeAttachment({id,remaining:host ? 4096 : 65});
    socket.send(JSON.stringify({room}));
    return new Response(null,{status:101,webSocket:client});
  }

  webSocketMessage(socket, data) {
    const state = socket.deserializeAttachment();
    const host = state.id === 'host';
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
    } else if (typeof message?.ice?.candidate === 'string' && message.ice.candidate.startsWith('candidate:') &&
               message.ice.candidate.length <= 1024) {
      payload.ice = {candidate:message.ice.candidate,sdpMLineIndex:0};
    } else return socket.close(1008);
    target.send(JSON.stringify(payload));
  }

  webSocketClose(socket) {
    const {id} = socket.deserializeAttachment();
    if (id === 'host') {
      for (const other of this.state.getWebSockets()) if (open(other) && other !== socket) other.close(1000);
    } else {
      this.state.getWebSockets('host').find(open)?.send(JSON.stringify({peer:id,close:true}));
    }
    if (socket.readyState < 3) socket.close(1000);
  }

  webSocketError(socket) { this.webSocketClose(socket); }
}
