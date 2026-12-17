import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {availableParallelism} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {parseArgs} from 'node:util';
import {installPeerBenchmark} from './helpers/peer-benchmark-probe.mjs';

const usage = `Usage (Node.js 22+):
  node apps/web/scripts/bench-peer-quality.mjs --id RUN --clip LABEL@SECONDSs --network LABEL --quality auto|source|720|480|360 --viewer LABEL=PORT [--viewer LABEL=PORT ...]
  node apps/web/scripts/bench-peer-quality.mjs --compare DIRECTORY

Options:
  --host PORT          dedicated host browser DevTools port (default 9222)
  --origin URL         same Virelo origin on all devices (default https://app.virelo.dev)
  --out DIRECTORY      directory for per-run JSON (default virelo-bench-results)
  --setup-seconds N    time to sign in and open every detail page (default 120)
  --play-seconds N     time to start and finish the clip after the START cue (default 180)
  --help
See apps/web/docs/webrtc-performance.md for browser/ADB setup and measurement definitions.`;

const {values:options} = parseArgs({options:{
  id:{type:'string'}, clip:{type:'string'}, network:{type:'string'}, quality:{type:'string'},
  viewer:{type:'string', multiple:true}, host:{type:'string', default:'9222'},
  origin:{type:'string', default:'https://app.virelo.dev'}, out:{type:'string', default:'virelo-bench-results'},
  'setup-seconds':{type:'string', default:'120'}, 'play-seconds':{type:'string', default:'180'},
  compare:{type:'string'}, help:{type:'boolean'}
}});

function positiveInteger(value, name) {
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1) throw new Error(`Invalid ${name}`);
  return number;
}

function portNumber(value) {
  const port = positiveInteger(value, 'DevTools port');
  if (port > 65535) throw new Error('Invalid DevTools port');
  return port;
}

async function devtools(port, path) {
  const response = await fetch(`http://127.0.0.1:${port}/json/${path}`, {signal:AbortSignal.timeout(5000)});
  if (!response.ok) throw new Error(`DevTools on port ${port} returned HTTP ${response.status}`);
  return response.json();
}

async function openCdp(port, debuggerUrl) {
  if (!debuggerUrl) throw new Error(`No WebSocket target on port ${port}`);
  const {pathname} = new URL(debuggerUrl);
  const socket = new WebSocket(`ws://127.0.0.1:${port}${pathname}`);
  const pending = new Map();
  let nextId = 0;
  socket.addEventListener('message', ({data}) => {
    const {id, result, error} = JSON.parse(data);
    const reply = pending.get(id);
    if (reply) error ? reply.reject(new Error(error.message)) : reply.resolve(result);
  });
  socket.addEventListener('close', () => {
    for (const reply of pending.values()) reply.reject(new Error(`DevTools disconnected on port ${port}`));
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.close(); reject(new Error(`DevTools timed out on port ${port}`)); }, 5000);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, {once:true});
    socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error(`Cannot connect to DevTools on port ${port}`)); }, {once:true});
  });
  return {
    async send(method, params = {}) {
      const id = ++nextId;
      let timer;
      try {
        return await new Promise((resolve, reject) => {
          pending.set(id, {resolve, reject});
          timer = setTimeout(() => reject(new Error(`${method} timed out on port ${port}`)), 5000);
          socket.send(JSON.stringify({id, method, params}));
        });
      } finally {
        clearTimeout(timer);
        pending.delete(id);
      }
    },
    close: () => socket.close()
  };
}

async function attachViewer(viewer, origin) {
  const [tabs, browser] = await Promise.all([devtools(viewer.port, 'list'), devtools(viewer.port, 'version')]);
  viewer.browser = browser.Browser ?? null;
  const pages = tabs.filter(tab => tab.type === 'page' && new URL(tab.url).origin === origin);
  if (pages.length !== 1) throw new Error(`Open exactly one tab at ${origin} on ${viewer.label} (port ${viewer.port})`);
  const cdp = await openCdp(viewer.port, pages[0].webSocketDebuggerUrl);
  try {
    const source = `(${installPeerBenchmark})(${JSON.stringify(origin)})`;
    viewer.evaluate = async expression => {
      const {result, exceptionDetails} = await cdp.send('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true});
      if (exceptionDetails) throw new Error(`Benchmark evaluation failed on ${viewer.label}`);
      return result.value;
    };
    viewer.state = () => viewer.evaluate('window.__vireloPeerBench?.state()');
    await cdp.send('Page.enable');
    const {identifier} = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {source});
    viewer.close = async () => {
      try {
        await cdp.send('Page.removeScriptToEvaluateOnNewDocument', {identifier});
        await viewer.evaluate('window.__vireloPeerBench?.dispose()');
      } finally {
        cdp.close();
      }
    };
    await viewer.evaluate(source);
  } catch (error) {
    if (viewer.close) await viewer.close().catch(() => {});
    else cdp.close();
    throw error;
  }
}

async function collectCpu(host, samples, signal) {
  while (!signal.aborted) {
    const before = Date.now();
    const {processInfo} = await host.send('SystemInfo.getProcessInfo');
    samples.push({at:(before + Date.now()) / 2, processes:processInfo});
    await delay(1000, undefined, {signal}).catch(error => {
      if (error.name !== 'AbortError') throw error;
    });
  }
}

function cpuWindow(samples, start, end, logicalCpus) {
  const pairs = samples.slice(1).map((after, i) => [samples[i], after])
    .filter(([a, b]) => a.at >= start && b.at <= end && b.at > a.at);
  let wallSeconds = 0;
  let cpuSeconds = 0;
  let peakCorePct = 0;
  let intervalsWithProcessChanges = 0;
  for (const [a, b] of pairs) {
    const initial = new Map(a.processes.map(p => [p.id, p.cpuTime]));
    const stable = b.processes.filter(p => initial.has(p.id) && p.cpuTime >= initial.get(p.id));
    if (stable.length !== a.processes.length || stable.length !== b.processes.length) intervalsWithProcessChanges++;
    const elapsed = (b.at - a.at) / 1000;
    const used = stable.reduce((sum, p) => sum + p.cpuTime - initial.get(p.id), 0);
    wallSeconds += elapsed;
    cpuSeconds += used;
    peakCorePct = Math.max(peakCorePct, 100 * used / elapsed);
  }
  if (!wallSeconds) return null;
  const meanCorePct = 100 * cpuSeconds / wallSeconds;
  return {
    intervals:pairs.length, sampledSeconds:wallSeconds, intervalsWithProcessChanges,
    meanCorePct, peakCorePct, meanMachinePct:meanCorePct / logicalCpus, peakMachinePct:peakCorePct / logicalCpus
  };
}

async function until(seconds, check, signal) {
  const deadline = Date.now() + seconds * 1000;
  while (!signal.aborted && Date.now() < deadline) {
    if (await check()) return true;
    await delay(300);
  }
  return false;
}

async function observe(viewer) {
  try {
    viewer.last = (await viewer.state()) ?? null;
    viewer.connectionReady ||= viewer.last?.peers.some(peer => peer.lowerQuality !== null) === true;
  } catch {
    viewer.last = null;
  }
}

async function clockOffset(viewer) {
  let best;
  for (let sample = 0; sample < 3; sample++) {
    const before = Date.now();
    const remote = await viewer.evaluate('Date.now()');
    const after = Date.now();
    const roundTripMs = after - before;
    if (!best || roundTripMs < best.roundTripMs) best = {offsetMs:(before + after) / 2 - remote, roundTripMs};
  }
  return best;
}

async function ice(viewer) {
  try {
    return await viewer.evaluate('window.__vireloPeerBench?.ice()') ?? null;
  } catch {
    return null;
  }
}

function comparable(result, clipSeconds) {
  return result?.status === 'ended' && !result.wasHidden && !result.nonDefaultRate &&
    result.firstMediaTime >= 0 && result.firstMediaTime <= 1 &&
    Math.abs(result.durationSec - clipSeconds) < 0.5 && result.endMediaTime >= clipSeconds - 0.5 &&
    result.payload.other === 0 && result.payload.read + result.payload.quality > 0;
}

async function measure() {
  const {id, clip, network, quality} = options;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id ?? '') || !clip || !network ||
      !['auto', 'source', '720', '480', '360'].includes(quality) || !options.viewer?.length) {
    throw new Error(usage);
  }
  // Label the clip with its duration so resumed, short, and wrong clips are easy to spot.
  const duration = positiveInteger(clip.match(/@([0-9]+)s$/)?.[1] ?? '', 'clip duration (use LABEL@SECONDSs)');
  const hostPort = portNumber(options.host);
  const setupSeconds = positiveInteger(options['setup-seconds'], '--setup-seconds');
  const playSeconds = positiveInteger(options['play-seconds'], '--play-seconds');
  const url = new URL(options.origin);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) {
    throw new Error('Use an HTTPS origin or localhost');
  }
  const viewers = options.viewer.map(value => {
    const parts = value.match(/^([a-zA-Z0-9_-]+)=(\d+)$/);
    if (!parts) throw new Error('Use --viewer LABEL=PORT');
    return {label:parts[1], port:portNumber(parts[2])};
  });
  const ports = new Set([hostPort, ...viewers.map(v => v.port)]);
  if (ports.size !== viewers.length + 1 || new Set(viewers.map(v => v.label)).size !== viewers.length) {
    throw new Error('Use distinct local DevTools ports and viewer labels');
  }

  const cpuSamples = [];
  const logicalCpus = availableParallelism();
  const origin = url.origin;
  const report = {schema:1, id, clip, duration, network, quality, origin, hostBrowser:null, logicalCpus, cpuSamples, viewers:[]};
  const output = join(options.out, `${id}.json`);
  await mkdir(options.out, {recursive:true});
  // Reserve the name before measuring to prevent a repeat run from clobbering an existing result.
  await writeFile(output, JSON.stringify({...report, status:'in_progress'}) + '\n', {flag:'wx'});

  const abort = new AbortController();
  const cpuStop = new AbortController();
  const interrupt = () => abort.abort();
  process.once('SIGINT', interrupt);
  let host, cpuTask, baselineStart, baselineEnd;
  let phase = 'setup';
  try {
    const browser = await devtools(hostPort, 'version');
    report.hostBrowser = browser.Browser ?? null;
    host = await openCdp(hostPort, browser.webSocketDebuggerUrl);
    const attached = await Promise.allSettled(viewers.map(v => attachViewer(v, origin)));
    const failure = attached.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;

    console.log('Sign in from each viewer tab and open the same clip’s detail page. Leave Play untouched.');
    const ready = await until(setupSeconds, async () => {
      await Promise.all(viewers.map(observe));
      return viewers.every(v => v.last?.ready && v.last.detail && v.last.frameCallback);
    }, abort.signal);
    if (!ready) {
      report.status = abort.signal.aborted ? 'interrupted' : 'setup_timeout';
      return;
    }
    await Promise.all(viewers.map(async v => {
      v.detailReady = true;
      v.iceBefore = await ice(v);
      v.clock = await clockOffset(v);
    }));

    phase = 'baseline';
    cpuTask = collectCpu(host, cpuSamples, cpuStop.signal).catch(error => {
      report.cpuError = error.message;
    });
    console.log('Measuring idle host CPU for 8 seconds. Keep every tab visible.');
    baselineStart = Date.now();
    await until(8, async () => false, abort.signal);
    baselineEnd = Date.now();
    if (abort.signal.aborted) {
      report.status = 'interrupted';
      return;
    }

    phase = 'playback';
    await Promise.all(viewers.map(v => v.evaluate(`window.__vireloPeerBench.arm(${JSON.stringify(quality)})`)));
    console.log('START. Tap Play on every viewer within 5 seconds. Let the clip finish at 1×.');
    const done = await until(playSeconds, async () => {
      await Promise.all(viewers.map(observe));
      return viewers.every(v => v.last?.run?.finishedAt);
    }, abort.signal);
    report.status = abort.signal.aborted ? 'interrupted' : done ? 'finished' : 'playback_timeout';
  } catch (error) {
    report.status = 'runner_error';
    report.error = String(error.message);
    process.exitCode = 1;
  } finally {
    cpuStop.abort();
    await cpuTask;
    await Promise.all(viewers.map(async v => {
      if (!v.state) return;
      if (phase === 'playback') {
        const status = abort.signal.aborted ? 'interrupted' : 'timeout';
        await v.evaluate(`window.__vireloPeerBench?.stop(${JSON.stringify(status)})`).catch(() => {});
      }
      await observe(v);
      v.iceAfter = await ice(v);
      await v.close().catch(() => {});
    }));
    host?.close();
    process.removeListener('SIGINT', interrupt);

    report.viewers = viewers.map(v => ({
      label:v.label, browser:v.browser ?? null, connectionReady:v.connectionReady === true,
      detailReady:v.detailReady === true || v.last?.detail === true, clock:v.clock ?? null,
      sessionCount:v.last?.peers.length ?? 0, peers:v.last?.peers ?? [],
      iceBefore:v.iceBefore ?? null, iceAfter:v.iceAfter ?? null,
      status:v.last?.run?.status ?? (phase === 'playback' ? 'probe_lost' : 'setup_incomplete'),
      playback:v.last?.run ?? null, comparable:comparable(v.last?.run, duration) === true
    }));
    const started = report.viewers.filter(v => v.clock && v.playback?.startedAt != null);
    const first = Math.min(...started.map(v => v.playback.startedAt + v.clock.offsetMs));
    const last = Math.max(...started.map(v => v.playback.startedAt + v.clock.offsetMs));
    const allEnd = Math.max(...started.map(v => v.playback.finishedAt + v.clock.offsetMs));
    report.startSpreadMs = started.length === viewers.length ? last - first : null;
    report.comparable = report.status === 'finished' && report.viewers.every(v => v.comparable) && report.startSpreadMs <= 5000;
    report.hostCpu = {
      idle:baselineStart ? cpuWindow(cpuSamples, baselineStart, baselineEnd, logicalCpus) : null,
      playback:started.length ? cpuWindow(cpuSamples, first, allEnd, logicalCpus) : null
    };
    await writeFile(output, JSON.stringify(report, null, 2) + '\n');
    console.log(`${output} (${report.status})`);
    for (const viewer of report.viewers) {
      const p = viewer.playback;
      console.log(p ? `${viewer.label}: ${viewer.status}, first frame ${p.firstFrameMs?.toFixed(0) ?? 'n/a'} ms, ${p.payload.read + p.payload.quality} video bytes, ${p.stallsMs.length} stalls, heights ${p.resolutions.map(r => r.height).join(' → ') || 'n/a'}` : `${viewer.label}: ${viewer.status}`);
    }
    if (report.error) console.error(report.error);
    if (!report.comparable) process.exitCode = 1;
  }
}

function csv(value) {
  return `"${String(value ?? '').replaceAll('"', '""')}"`;
}

async function compare(directory) {
  const headings = [
    'run','clip','network','quality','requested_viewers','viewer','status','run_comparable','viewer_comparable',
    'connection_ready','start_spread_ms','first_frame_ms','stall_count','stall_ms','unfinished_wait_ms',
    'binary_media_bytes','original_bytes','converted_bytes','unclassified_binary_bytes','actual_short_sides',
    'quality_errors','quality_restarts','sessions','host_idle_machine_pct','host_playback_mean_machine_pct',
    'host_playback_peak_machine_pct','host_idle_churn_intervals','host_playback_churn_intervals',
    'ice_local','ice_remote','ice_protocol'
  ];
  console.log(headings.join(','));
  for (const name of (await readdir(directory)).filter(name => name.endsWith('.json')).sort()) {
    const report = JSON.parse(await readFile(join(directory, name), 'utf8'));
    if (report.schema !== 1 || !Array.isArray(report.viewers)) continue;
    for (const v of report.viewers) {
      const p = v.playback;
      const idle = report.hostCpu?.idle;
      const cpu = report.hostCpu?.playback;
      const route = v.iceBefore;
      console.log([
        report.id, report.clip, report.network, report.quality, report.viewers.length, v.label, v.status,
        report.comparable, v.comparable, v.connectionReady, report.startSpreadMs, p?.firstFrameMs,
        p?.stallsMs.length, p?.stallsMs.reduce((a, b) => a + b, 0), p?.unfinishedWaitMs,
        p ? p.payload.read + p.payload.quality : null, p?.payload.read, p?.payload.quality, p?.payload.other,
        p?.resolutions.map(r => r.height).join('>'), p?.qualityErrors, p?.qualityRestarts, v.sessionCount,
        idle?.meanMachinePct, cpu?.meanMachinePct, cpu?.peakMachinePct,
        idle?.intervalsWithProcessChanges, cpu?.intervalsWithProcessChanges,
        route?.local, route?.remote, route?.protocol
      ].map(csv).join(','));
    }
  }
}

try {
  if (options.help) console.log(usage);
  else if (options.compare) await compare(options.compare);
  else await measure();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
