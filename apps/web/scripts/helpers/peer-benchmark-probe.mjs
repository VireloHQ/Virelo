// Serialized into the viewer tab by the benchmark runner. Keep this function self-contained.
export function installPeerBenchmark(origin) {
  if (window.top !== window || location.origin !== origin || window.__vireloPeerBench) return;
  const preferenceKey = 'virelo-webrtc-quality:v1';
  const controller = new AbortController();
  const {signal} = controller;
  const prototype = RTCPeerConnection.prototype;
  const createChannel = prototype.createDataChannel;
  const getItem = Storage.prototype.getItem;
  const peers = [];
  let ready = false;
  let run;
  let frame;

  function benchPreference(key) {
    if (key === preferenceKey && this === localStorage && (run?.status === 'armed' || run?.status === 'playing')) {
      return run.quality;
    }
    return getItem.call(this, key);
  }
  Storage.prototype.getItem = benchPreference;

  function watchChannel(channel, peer) {
    const send = channel.send;
    const requests = new Map();
    let bytes = 0;
    const info = {peer, channel, unclassified: () => bytes, states:[peer.iceConnectionState]};
    peers.push(info);
    peer.addEventListener('iceconnectionstatechange', () => {
      info.states.push(peer.iceConnectionState);
    }, {signal});
    channel.send = function(message) {
      send.call(this, message);
      if (typeof message !== 'string') return;
      const {type, request, height, start} = JSON.parse(message);
      if (type !== 'read' && type !== 'quality' && type !== 'thumbnail') return;
      const active = run?.status === 'playing';
      requests.set(request, {type, active});
      if (!active) return;
      run.requests[type]++;
      if (type === 'quality' && start !== undefined) {
        run.qualityStarts[height] = (run.qualityStarts[height] ?? 0) + 1;
      }
    };
    channel.addEventListener('message', ({data}) => {
      if (data instanceof ArrayBuffer) {
        if (run?.status === 'playing') bytes += data.byteLength;
        return;
      }
      if (typeof data !== 'string') return;
      const {type, request, ok, restart, lowerQuality} = JSON.parse(data);
      if (type === 'ready') {
        ready = true;
        info.lowerQuality = lowerQuality === true;
      }
      if (type !== 'end') return;
      const pending = requests.get(request);
      requests.delete(request);
      if (run?.status === 'playing') {
        // Virelo sends the binary chunks of one response immediately before its end message.
        const bucket = pending?.active ? pending.type : 'other';
        run.payload[bucket] += bytes;
        if (pending?.active && pending.type === 'quality' && !ok) {
          run[restart ? 'qualityRestarts' : 'qualityErrors']++;
        }
      }
      bytes = 0;
    }, {signal});
    signal.addEventListener('abort', () => { channel.send = send; }, {once:true});
  }

  function createBenchChannel(...args) {
    const channel = createChannel.apply(this, args);
    if (channel.label === 'virelo') watchChannel(channel, this);
    return channel;
  }
  prototype.createDataChannel = createBenchChannel;

  function finish(status, now = performance.now()) {
    if (!run || run.finishedAt !== null) return;
    run.status = status;
    run.finishedAt = Date.now();
    run.elapsedMs = run.startTime === null ? null : now - run.startTime;
    run.unfinishedWaitMs = run.waitingAt === null ? null : now - run.waitingAt;
    run.payload.other += peers.reduce((total, peer) => total + peer.unclassified(), 0);
    if (frame) frame.video.cancelVideoFrameCallback(frame.id);
    frame = undefined;
  }

  function onFrame(video, now, metadata) {
    frame = undefined;
    if (run?.status !== 'playing' || video.paused || video.seeking) return;
    if (run.firstFrameMs === null) {
      run.firstFrameMs = now - run.startTime;
      run.firstMediaTime = metadata.mediaTime;
    }
    if (run.waitingAt !== null) {
      const duration = now - run.waitingAt;
      if (duration >= 250) run.stallsMs.push(duration);
      run.waitingAt = null;
    }
    const height = Math.min(video.videoWidth, video.videoHeight);
    if (height && run.resolutions.at(-1)?.height !== height) {
      run.resolutions.push({height, mediaTime:metadata.mediaTime});
    }
  }

  document.addEventListener('click', event => {
    const detailPlay = document.querySelector('.detail-actions button');
    if (run?.status !== 'armed' || !event.isTrusted || !detailPlay?.contains(event.target)) return;
    run.status = 'playing';
    run.startTime = performance.now();
    run.startedAt = Date.now();
    run.wasHidden = document.hidden;
  }, {capture:true, signal});

  function playerEvent(event) {
    const video = event.target;
    if (run?.status !== 'playing' || !(video instanceof HTMLVideoElement) || !video.matches('.player video')) return;
    if (event.type === 'ended') {
      run.durationSec = Number.isFinite(video.duration) ? video.duration : null;
      run.endMediaTime = video.currentTime;
      finish(run.firstFrameMs === null ? 'ended_without_frame' : 'ended');
      return;
    }
    if (video.playbackRate !== 1) run.nonDefaultRate = true;
    if (event.type === 'waiting' && run.firstFrameMs !== null && !video.seeking && !video.paused) {
      run.waitingAt ??= performance.now();
    }
    if (frame?.video !== video && frame) {
      frame.video.cancelVideoFrameCallback(frame.id);
      frame = undefined;
    }
    if (!frame && !video.paused) {
      const id = video.requestVideoFrameCallback((now, metadata) => onFrame(video, now, metadata));
      frame = {video, id};
    }
  }
  for (const type of ['play', 'playing', 'waiting', 'resize', 'ended', 'ratechange']) {
    document.addEventListener(type, playerEvent, {capture:true, signal});
  }
  document.addEventListener('visibilitychange', () => {
    if (run?.status === 'playing' && document.hidden) run.wasHidden = true;
  }, {signal});

  window.__vireloPeerBench = {
    state() {
      if (run?.status === 'playing' && document.querySelector('.player-status.error')) finish('playback_error');
      return {
        ready: ready && peers.some(({channel}) => channel.readyState === 'open'),
        detail: !!document.querySelector('.detail-actions button'),
        frameCallback: typeof HTMLVideoElement.prototype.requestVideoFrameCallback === 'function',
        peers: peers.map(({states, lowerQuality}) => ({states, lowerQuality:lowerQuality ?? null})),
        run: run ?? null
      };
    },
    async ice() {
      const {peer} = peers.at(-1) ?? {};
      if (!peer) return null;
      const stats = await peer.getStats();
      const transport = [...stats.values()].find(row => row.type === 'transport' && row.selectedCandidatePairId);
      const pair = transport && stats.get(transport.selectedCandidatePairId);
      if (!pair) return null;
      const local = stats.get(pair.localCandidateId);
      const remote = stats.get(pair.remoteCandidateId);
      return {
        local: local?.candidateType ?? null, remote: remote?.candidateType ?? null,
        protocol: local?.protocol ?? null, rttMs: Number.isFinite(pair.currentRoundTripTime) ? pair.currentRoundTripTime * 1000 : null
      };
    },
    arm(quality) {
      run = {
        quality, status:'armed', startTime:null, startedAt:null, finishedAt:null, elapsedMs:null,
        firstFrameMs:null, firstMediaTime:null, durationSec:null, endMediaTime:null,
        payload:{read:0, quality:0, thumbnail:0, other:0},
        requests:{read:0, quality:0, thumbnail:0}, qualityStarts:{}, qualityErrors:0, qualityRestarts:0,
        resolutions:[], stallsMs:[], waitingAt:null, unfinishedWaitMs:null, wasHidden:false, nonDefaultRate:false
      };
    },
    stop(status) { finish(status); },
    dispose() {
      if (Storage.prototype.getItem === benchPreference) Storage.prototype.getItem = getItem;
      if (prototype.createDataChannel === createBenchChannel) prototype.createDataChannel = createChannel;
      controller.abort();
      delete window.__vireloPeerBench;
    }
  };
}
