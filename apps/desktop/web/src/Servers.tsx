import { Choice } from './Choice';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowSquareOut,
  ArrowsClockwise,
  BookmarkSimple,
  CheckCircle,
  Desktop,
  FolderPlus,
  Globe,
  Key,
  Plug,
  Power,
  PencilSimple,
  ClockCounterClockwise,
  Trash
} from '@phosphor-icons/react';
import { invoke } from './bridge';
import { hostingInvitation } from '../../../web/web/src/hosting/sharing-policy';
import { msg } from './i18n';
import {
  storageKey,
  oldKey,
  readDestinations,
  remember as rememberDestination,
  type Destination
} from './connections';
import './servers.css';

export type Connection = {
  id: number;
  address: string;
  name: string;
  admin: boolean;
  play: boolean;
  monitoring: boolean;
  canScan: boolean;
  canAdd: boolean;
};
type Offer = {
  address: string;
  setup: boolean;
  local: boolean;
  insecure: boolean;
  notice: number;
  monitoring: boolean;
};
type Current = {
  interfaces: { name: string; address: string }[];
  url: string;
  identity: string;
  host: string;
  port: number;
  managed: boolean;
  scanRunning: boolean;
  pid: number;
  version: string;
  libraries: Array<{ id: number; label: string; path: string; persistent: number }>;
  addresses: { url: string; name: string }[];
};
type Snapshot = {
  current: Current | null;
  version: string;
  profile: string;
  configured: { host: string; port: number } | null;
  attached: boolean;
};
type Line = { text: string; level: number };
function readAddresses() {
  try {
    return readDestinations(localStorage.getItem(storageKey) ?? localStorage.getItem(oldKey));
  } catch {
    return [];
  }
}
function invitation(value: string) {
  const parsed = hostingInvitation(value);
  if (!parsed) return;
  const video = value.trim().match(/#share=[a-f0-9]{32}(\/[1-9]\d*)$/i)?.[1] ?? '';
  const path = parsed.origin === 'https://app.virelo.dev' ? '/' : '/app';
  return parsed.origin + path + '#share=' + parsed.room + video;
}

export function Full({
  connection,
  playing,
  connect
}: {
  connection?: Connection;
  playing: boolean;
  connect: () => void;
}) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  async function open(source: 'local' | 'server') {
    setWorking(true);
    setError('');
    try {
      if (source === 'local') {
        const manage = (request: object) => invoke<Snapshot>('manage_server', { request });
        let status = await manage({ action: 'status' });
        if (!status.current) {
          status = await manage({
            action: 'start',
            attached: true,
            host: '127.0.0.1',
            port: status.configured?.port ?? 0
          });
        }
        if (!status.current) throw 'not-running';
        await invoke('full_ui', { identity: status.current.identity });
      } else {
        await invoke('full_ui', { remote: connection?.id });
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setWorking(false);
    }
  }
  const disabled = working || playing;
  return (
    <section className="settings-view">
      <h1>{msg('Full Virelo')}</h1>
      <p>
        {msg(
          'Browse your server library with native playback. Switch back to the desktop player in Settings.'
        )}
      </p>
      {playing && <p role="alert">{msg('Close the player before switching modes.')}</p>}
      {error && <p role="alert">{msg(error)}</p>}
      {connection && (
        <div className="form-section">
          <h2>{connection.name}</h2>
          <code>{connection.address}</code>
          <button className="btn primary" disabled={disabled} onClick={() => void open('server')}>
            <Globe />
            {msg('Open connected server')}
          </button>
        </div>
      )}
      <div className="form-section">
        <h2>{msg('Local server')}</h2>
        <p>
          {msg(
            'Use the selected server profile. If stopped, it starts on this PC only and stops when you quit Virelo. Player folders stay private.'
          )}
        </p>
        <button className="btn primary" disabled={disabled} onClick={() => void open('local')}>
          <Desktop />
          {msg(working ? 'Connecting…' : 'Open full library')}
        </button>
      </div>
      <div className="form-section">
        <button className="btn" disabled={disabled} onClick={connect}>
          <Plug />
          {msg('Connect to server')}
        </button>
      </div>
    </section>
  );
}

export function Connect({ address, onDone }: { address: string; onDone: (v: Connection) => void }) {
  const [url, setUrl] = useState(address),
    [offer, setOffer] = useState<Offer>();
  const [remember, setRemember] = useState(false),
    [saved, setSaved] = useState(readAddresses);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [trust, setTrust] = useState(false),
    [notice, setNotice] = useState(false);
  const [label, setLabel] = useState('');
  const [editing, setEditing] = useState<Destination>();
  const first = useRef(true);
  function store(list: Destination[]) {
    setSaved(list);
    try {
      localStorage.setItem(storageKey, JSON.stringify(list));
      localStorage.removeItem(oldKey);
    } catch {
      setError('Unable to save this connection.');
    }
  }
  async function probe(value: string) {
    setBusy(true);
    setError('');
    setUrl(value);
    setEditing(undefined);
    setTrust(false);
    setNotice(false);
    try {
      const share = invitation(value);
      if (share) {
        await invoke('full_ui', { share });
        const existing = saved.find(s => s.address === share);
        if (remember || existing)
          store(
            rememberDestination(saved, {
              address: share,
              label: (invitation(url) === share && label.trim()) || existing?.label || 'WebRTC',
              saved: true,
              lastUsed: Date.now()
            })
          );
        setUrl('');
        setLabel('');
        setRemember(false);
        return;
      }
      const next = await invoke<Offer>('probe', { address: value });
      setOffer(next);
      const previous = saved.find(s => s.address === next.address);
      setLabel(previous?.label ?? '');
      setRemember(previous?.saved ?? false);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (first.current && address) void probe(address);
    first.current = false;
  }, [address]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!offer) return probe(url);
    const data = new FormData(event.currentTarget);
    if (offer.setup && data.get('password') !== data.get('repeat')) {
      setError('Passwords do not match');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await invoke<Connection>('connect', {
        address: offer.address,
        username: data.get('username'),
        password: data.get('password'),
        setup: offer.setup,
        notice: notice ? offer.notice : 0,
        acceptInsecure: trust
      });
      const name = label.trim();
      store(
        rememberDestination(saved, {
          address: result.address,
          label: name,
          saved: remember,
          lastUsed: Date.now()
        })
      );
      onDone({ ...result, name: name || new URL(result.address).host });
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="settings-view connect-view">
      <h1>{msg('Connect to a server')}</h1>
      <form className="form-section" onSubmit={submit}>
        {!offer ? (
          <>
            <label>
              {msg('Server address')} · {msg('WebRTC invitation or room code')}
              <input
                required
                value={url}
                autoFocus
                autoComplete="off"
                inputMode="url"
                placeholder="https://media.example.org"
                spellCheck={false}
                onChange={e => {
                  setUrl(e.currentTarget.value);
                  setRemember(false);
                  setLabel('');
                  setError('');
                }}
              />
            </label>
            {invitation(url) ? (
              <>
                <label className="check">
                  <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
                  {msg('Save this invitation on this device')}
                </label>
                {remember && (
                  <label>
                    {msg('Connection name')}
                    <input
                      value={label}
                      maxLength={80}
                      onChange={e => setLabel(e.target.value)}
                      placeholder="WebRTC"
                    />
                  </label>
                )}
              </>
            ) : (
              <p>{msg('Use HTTPS outside your network. You can also enter a local IP address and port.')}</p>
            )}
            <button disabled={busy} className="btn primary">
              <Plug />
              {msg(busy ? 'Connecting…' : invitation(url) ? 'Join via WebRTC' : 'Continue')}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="link ellipsis"
              onClick={() => {
                setOffer(undefined);
                setError('');
              }}
              disabled={busy}
            >
              <ArrowLeft />
              {offer.address}
            </button>
            {offer.setup && !offer.local ? (
              <p>{msg('Create the first administrator on the server PC.')}</p>
            ) : (
              <>
                <h2>{msg(offer.setup ? 'Create administrator' : 'Sign in')}</h2>
                {offer.insecure && (
                  <label className="check warning">
                    <input
                      type="checkbox"
                      checked={trust}
                      required
                      onChange={e => setTrust(e.target.checked)}
                    />
                    {msg('This LAN connection is not encrypted. Only continue on a network you trust.')}
                  </label>
                )}
                {offer.monitoring && (
                  <label className="check warning">
                    <input
                      type="checkbox"
                      checked={notice}
                      required
                      onChange={e => setNotice(e.target.checked)}
                    />
                    {msg('The server administrator can record my account activity and playback.')}
                  </label>
                )}
                <label>
                  {msg('Username')}
                  <input autoComplete="username" name="username" required maxLength={128} autoFocus />
                </label>
                <label>
                  {msg('Password')}
                  <input
                    type="password"
                    name="password"
                    required
                    autoComplete={offer.setup ? 'new-password' : 'current-password'}
                  />
                </label>
                {offer.setup && (
                  <label>
                    {msg('Confirm password')}
                    <input type="password" name="repeat" autoComplete="new-password" required />
                  </label>
                )}
                <label>
                  {msg('Connection name')}
                  <input
                    value={label}
                    autoComplete="off"
                    maxLength={80}
                    placeholder={new URL(offer.address).host}
                    onChange={e => {
                      setLabel(e.target.value);
                      setRemember(true);
                    }}
                  />
                </label>
                <label className="check">
                  <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
                  {msg('Save to saved servers')}
                </label>
                <small>
                  {msg('Successful connections appear in recent servers. Passwords are never saved.')}
                </small>
                <button className="btn primary" disabled={busy}>
                  {msg(busy ? 'Connecting…' : offer.setup ? 'Create administrator' : 'Sign in')}
                </button>
              </>
            )}
          </>
        )}
        {error && <p role="alert">{msg(error)}</p>}
      </form>
      {!offer &&
        [true, false].map(pinned => {
          const entries = saved.filter(s => s.saved === pinned);
          if (!entries.length) return null;
          return (
            <div className="form-section" key={String(pinned)}>
              <h2>{msg(pinned ? 'Saved servers' : 'Recent servers')}</h2>
              {entries.map(s =>
                editing?.address === s.address ? (
                  <form
                    className="row destination-editor"
                    key={s.address}
                    onSubmit={e => {
                      e.preventDefault();
                      store(rememberDestination(saved, { ...editing, saved: true }));
                      setEditing(undefined);
                    }}
                  >
                    <input
                      aria-label={msg('Connection name')}
                      maxLength={80}
                      autoFocus
                      required
                      pattern=".*\S.*"
                      value={editing.label}
                      onChange={e => setEditing({ ...editing, label: e.target.value })}
                    />
                    <button className="btn primary">{msg('Save')}</button>
                    <button type="button" className="link" onClick={() => setEditing(undefined)}>
                      {msg('Cancel')}
                    </button>
                  </form>
                ) : (
                  <div className="row destination" key={s.address}>
                    <button className="link" disabled={busy} onClick={() => void probe(s.address)}>
                      {pinned ? <BookmarkSimple /> : <ClockCounterClockwise />}
                      <span>
                        <strong>{s.label || new URL(s.address).host}</strong>
                        <small>
                          {s.address.includes('#') ? 'WebRTC' : s.address}
                          {s.lastUsed ? ' · ' + new Date(s.lastUsed).toLocaleDateString() : ''}
                        </small>
                      </span>
                    </button>
                    <button
                      className="icon"
                      disabled={busy}
                      aria-label={msg(pinned ? 'Rename' : 'Save')}
                      onClick={() => setEditing({ ...s, label: s.label || new URL(s.address).host })}
                    >
                      <PencilSimple />
                    </button>
                    <button
                      className="icon"
                      disabled={busy}
                      aria-label={msg('Remove')}
                      onClick={() => store(saved.filter(x => x.address !== s.address))}
                    >
                      <Trash />
                    </button>
                  </div>
                )
              )}
            </div>
          );
        })}
    </section>
  );
}

export function Manage({ connect }: { connect: (address: string) => void }) {
  const [data, setData] = useState<Snapshot>();
  const [error, setError] = useState(''),
    [working, setWorking] = useState(false);
  const [port, setPort] = useState('0'),
    [bind, setBind] = useState('127.0.0.1');
  const [lifetime, setLifetime] = useState(false),
    [saved, setSaved] = useState(false);
  const [tab, setTab] = useState<'overview' | 'logs' | 'profile'>('overview');
  const [logError, setLogError] = useState('');
  const [logs, setLogs] = useState<Line[]>([]),
    [paused, setPaused] = useState(false),
    [filter, setFilter] = useState(''),
    [level, setLevel] = useState(0);
  const [user, setUser] = useState(''),
    [password, setPassword] = useState(''),
    [showPassword, setShowPassword] = useState(false);
  const busy = useRef(false),
    tail = useRef<HTMLDivElement>(null);
  const current = data?.current;
  const live = !!current,
    sharing = !!current && !['127.0.0.1', '::1'].includes(current.host);
  const planned = !['127.0.0.1', '::1'].includes(bind);
  const disabled = working || !data;
  const mounted = useRef(true);
  async function run(action: string, quiet = false) {
    if (busy.current) return;
    busy.current = true;
    if (!quiet) {
      setError('');
      setWorking(true);
      setSaved(false);
      setPassword('');
      setShowPassword(false);
    }
    try {
      const result = await invoke<Snapshot & { password?: string; entries?: Line[] }>('manage_server', {
        request: {
          action,
          identity: current?.identity,
          host: bind,
          port: Number(port),
          username: action === 'reset' ? user : undefined,
          attached: lifetime
        }
      });
      if (!mounted.current) return;
      if (result.entries) {
        setLogError('');
        setLogs(result.entries);
        return;
      }
      if (result.password) {
        setPassword(result.password);
        setUser('');
        return;
      }
      setData(result);
      if (action === 'status') setError(previous => (previous === 'server-runtime' ? '' : previous));
      if (!quiet || current?.identity !== result.current?.identity) {
        setLogError('');
        setBind(result.current?.host ?? '127.0.0.1');
        setPort(String(result.configured?.port ?? result.current?.port ?? 0));
        setLogs([]);
      }
      if (action === 'configure') setSaved(true);
    } catch (e) {
      if (action === 'logs') setLogError(String(e));
      else if (e !== 'cancelled' && (e !== 'busy' || !data)) setError(String(e));
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }
  useEffect(() => {
    mounted.current = true;
    void run('status');
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!data) return;
    const id = window.setInterval(
      () => {
        if (document.hidden || busy.current) return;
        if (tab === 'logs') {
          if (!paused) void run('logs', true);
        } else if (tab === 'overview' && live) void run('status', true);
      },
      tab === 'logs' ? 1800 : 4500
    );
    return () => clearInterval(id);
  }, [tab, paused, data, bind, port]);
  useEffect(() => {
    if (!paused && tail.current) tail.current.scrollTop = tail.current.scrollHeight;
  }, [logs, paused]);
  useEffect(() => {
    if (!password) return;
    const id = setTimeout(() => setPassword(''), 60000);
    return () => clearTimeout(id);
  }, [password]);
  return (
    <section className="settings-view server-view">
      <div className="heading">
        <h1>{msg('Local server')}</h1>
        <button
          className="icon"
          disabled={working}
          aria-label={msg('Refresh')}
          onClick={() => void run('status')}
        >
          <ArrowsClockwise />
        </button>
      </div>
      <p>{msg('Your local library stays private. Only folders you add to the server can be shared.')}</p>
      <div className="tabs">
        {(['overview', 'logs', 'profile'] as const).map((key, i) => (
          <button
            key={key}
            aria-pressed={tab === key}
            onClick={() => {
              setTab(key);
              setPassword('');
              if (key === 'logs') void run('logs', true);
            }}
          >
            {msg(['Overview', 'Live logs', 'Server profile'][i])}
          </button>
        ))}
      </div>
      {error && (tab !== 'logs' || error !== logError) && <p role="alert">{msg(error)}</p>}
      {tab === 'overview' && (
        <>
          <div className="server-state">
            <div className="row">
              <div className="state-heading">
                {sharing ? <Globe /> : <Desktop />}
                <div>
                  <h2>
                    {msg(
                      current
                        ? sharing
                          ? 'Network sharing'
                          : 'This PC only'
                        : data
                          ? 'Server stopped'
                          : error
                            ? 'Server status unavailable'
                            : 'Checking server…'
                    )}
                  </h2>
                  <small>
                    {current ? current.url + ' · PID ' + current.pid : 'Virelo ' + (data?.version ?? '')}
                  </small>
                </div>
              </div>
              {!data && error ? (
                <button className="btn primary" disabled={working} onClick={() => void run('status')}>
                  <ArrowsClockwise />
                  {msg('Retry')}
                </button>
              ) : current ? (
                <div className="actions">
                  <button
                    className="icon"
                    aria-label={msg('Open in browser')}
                    onClick={() => void run('browser')}
                  >
                    <ArrowSquareOut />
                  </button>
                  <button className="btn primary" onClick={() => connect(current.url)}>
                    {msg('Connect')}
                  </button>
                </div>
              ) : (
                <button
                  className="btn primary"
                  disabled={disabled || planned || Number(port) > 65535}
                  onClick={() => void run('start')}
                >
                  <Power />
                  {msg('Start server')}
                </button>
              )}
            </div>
            {current?.addresses.map(entry => (
              <div className="row" key={entry.url}>
                <span>{entry.name}</span>
                <code>{entry.url}</code>
              </div>
            ))}
          </div>
          <form
            className="form-section"
            onSubmit={e => {
              e.preventDefault();
              void run(live ? 'restart' : 'configure');
            }}
          >
            <h2>{msg('Network')}</h2>
            <div className="fields">
              <label>
                {msg('Access')}
                <Choice
                  label={msg('Access')}
                  value={bind}
                  disabled={!!data?.attached}
                  onChange={setBind}
                  options={[
                    ['127.0.0.1', msg('This PC only') + ' · IPv4'],
                    ['::1', msg('This PC only') + ' · IPv6'],
                    ...(current
                      ? ([
                          ['0.0.0.0', msg('Share on network') + ' · IPv4'],
                          ['::', msg('Share on network') + ' · IPv6'],
                          ...current.interfaces.map(n => [n.address, n.name + ' · ' + n.address])
                        ] as [string, string][])
                      : [])
                  ]}
                />
              </label>
              <label>
                {msg('Port')}
                <input
                  required
                  type="number"
                  value={port}
                  min={0}
                  max={65535}
                  step={1}
                  disabled={!!data?.attached}
                  onChange={e => setPort(e.target.value)}
                />
              </label>
            </div>
            <p>{msg('Use 0 for an available port. Network sharing requires a separate confirmation.')}</p>
            {!live && (
              <label className="check">
                <input type="checkbox" checked={lifetime} onChange={e => setLifetime(e.target.checked)} />
                {msg('Stop the server when Virelo closes')}
              </label>
            )}
            {live && !current?.managed && (
              <p>
                {msg(
                  data?.attached
                    ? 'Stop the server before changing network settings.'
                    : 'This server is supervised externally.'
                )}
              </p>
            )}
            <div className="actions">
              <button className="btn" type="submit" disabled={disabled || (live && !current?.managed)}>
                {msg(!live ? 'Save port' : planned ? 'Restart and share' : 'Restart server')}
              </button>
              {live && (
                <button
                  className="btn"
                  type="button"
                  disabled={disabled || (!current?.managed && !data?.attached)}
                  onClick={() => void run('stop')}
                >
                  {msg('Stop server')}
                </button>
              )}
              {saved && (
                <span className="success">
                  <CheckCircle />
                  {msg('Saved')}
                </span>
              )}
            </div>
          </form>
          {current && (
            <div className="form-section">
              <h2>{msg('Server libraries')}</h2>
              {current.libraries.map(f => (
                <div className="row" key={f.id}>
                  <span>
                    <b>{f.label}</b>
                    <small>{f.path}</small>
                  </span>
                  {!f.persistent && <small>{msg('Temporary')}</small>}
                </div>
              ))}
              <div className="actions">
                <button className="btn" disabled={disabled} onClick={() => void run('addMedia')}>
                  <FolderPlus />
                  {msg('Add for this run')}
                </button>
                <button
                  className="btn"
                  disabled={disabled || current.scanRunning}
                  onClick={() => void run('scan')}
                >
                  {msg(current.scanRunning ? 'Scanning…' : 'Scan now')}
                </button>
                <button className="link" onClick={() => void run('browser')}>
                  {msg('Manage in browser')}
                  <ArrowSquareOut />
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {tab === 'logs' && (
        <div className="form-section">
          <div className="actions">
            <input
              type="search"
              placeholder={msg('Search logs')}
              value={filter}
              onChange={e => setFilter(e.target.value)}
            />
            <Choice
              label={msg('Log level')}
              value={level}
              onChange={v => setLevel(Number(v))}
              options={[
                [0, msg('All levels')],
                [40, msg('Warnings')],
                [50, msg('Errors')]
              ]}
            />
            <button className="btn" onClick={() => setPaused(!paused)}>
              {msg(paused ? 'Resume' : 'Pause')}
            </button>
          </div>
          <div className="logs" tabIndex={0} ref={tail}>
            {logError && <p role="alert">{msg(logError)}</p>}
            {logs.length
              ? logs
                  .filter(row => row.level >= level && row.text.toLowerCase().includes(filter.toLowerCase()))
                  .map((r, i) => <div key={i}>{r.text}</div>)
              : !logError && msg('No log entries')}
          </div>
        </div>
      )}
      {tab === 'profile' && (
        <>
          <div className="form-section">
            <h2>{msg('Data folder')}</h2>
            <code>{data?.profile}</code>
            <p>
              {msg(
                'Each profile has separate accounts, libraries and settings. Switching profiles leaves background servers running.'
              )}
            </p>
            <div className="actions">
              <button
                className="btn"
                disabled={working || data?.attached}
                onClick={() => void run('default')}
              >
                {msg('Desktop profile')}
              </button>
              <button className="btn" disabled={working || data?.attached} onClick={() => void run('cli')}>
                {msg('CLI profile')}
              </button>
              <button className="btn" disabled={working || data?.attached} onClick={() => void run('choose')}>
                {msg('Choose folder')}
              </button>
            </div>
          </div>
          <form
            className="form-section"
            onSubmit={e => {
              e.preventDefault();
              void run('reset');
            }}
          >
            <h2>{msg('Administrator recovery')}</h2>
            <p>
              {msg(
                'Stop this server first. A new temporary password will sign this administrator out everywhere.'
              )}
            </p>
            <label>
              {msg('Username')}
              <input
                value={user}
                required
                disabled={live || disabled}
                maxLength={64}
                onChange={e => setUser(e.target.value)}
              />
            </label>
            <button className="btn" disabled={!user.trim() || live || disabled}>
              <Key />
              {msg('Reset password')}
            </button>
            {password && (
              <label>
                {msg('Temporary password')}
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="off"
                  readOnly
                  value={password}
                  onFocus={e => e.currentTarget.select()}
                />
                <button className="link" type="button" onClick={() => setShowPassword(!showPassword)}>
                  {msg(showPassword ? 'Hide' : 'Show password')}
                </button>
              </label>
            )}
          </form>
        </>
      )}
    </section>
  );
}
