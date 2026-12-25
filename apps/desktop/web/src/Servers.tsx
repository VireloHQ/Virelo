import { Choice } from './Choice';
import { useEffect, useId, useRef, useState } from 'react';
import {
  PlugsConnected,
  SignOut,
  ArrowSquareOut,
  ArrowsClockwise,
  BookmarkSimple,
  CaretRight,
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
import { msg } from './i18n';
import { destinationTitle, serverAddress, type Destination } from './connections';
import { invitation, type ServerList } from './useServers';
import './servers.css';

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
export function Connect({ servers }: { servers: ServerList }) {
  const { destinations, active, busy } = servers;
  const addressId = useId();
  const [url, setUrl] = useState('');
  const [save, setSave] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Destination>();
  const [confirm, setConfirm] = useState<string>();
  const share = invitation(url);

  function changeAddress(value: string) {
    setUrl(value);
    setError('');
    setConfirm(undefined);
    const link = invitation(value);
    const previous = destinations.find(d => d.address === serverAddress(link ?? value.trim()));
    setName(previous?.label ?? '');
    setSave(Boolean(link || previous?.saved));
  }

  async function connect(entry?: Destination, trust = false) {
    if (busy) return;
    const address = entry?.address ?? url.trim();
    setEditing(undefined);
    setError('');
    try {
      await servers.open({ address, label: entry?.label ?? name, save: entry?.saved ?? save, trust });
      changeAddress('');
    } catch (error) {
      if (error === 'permission-required') {
        if (entry) changeAddress(entry.address);
        setConfirm(address);
      } else setError(String(error));
    }
  }

  function row(entry: Destination) {
    const current = active?.address === entry.address;
    const peer = entry.address.includes('#');
    if (editing?.address === entry.address) {
      return (
        <form
          key={entry.address}
          className="row destination-editor"
          onSubmit={event => {
            event.preventDefault();
            if (!editing.label.trim()) return;
            servers.rename(editing);
            setEditing(undefined);
          }}
        >
          <input
            aria-label={msg('Connection name')}
            autoFocus
            maxLength={80}
            required
            value={editing.label}
            onChange={event => setEditing({ ...editing, label: event.target.value })}
          />
          <button className="btn primary" disabled={!editing.label.trim()}>
            {msg('Save')}
          </button>
          <button type="button" className="link" onClick={() => setEditing(undefined)}>
            {msg('Cancel')}
          </button>
        </form>
      );
    }
    return (
      <div className="destination" key={entry.address} data-current={current || undefined}>
        <button className="link" disabled={busy} onClick={() => void connect(entry)}>
          <span className="destination-glyph" aria-hidden="true">
            {peer || current ? <PlugsConnected /> : entry.saved ? <BookmarkSimple /> : <ClockCounterClockwise />}
          </span>
          <span className="destination-identity">
            <strong>
              <bdi>{destinationTitle(entry)}</bdi>
            </strong>
            <small>
              {peer ? (entry.label ? 'WebRTC · …' + entry.address.slice(-8) : 'WebRTC') : entry.address}
              {entry.lastUsed && !current ? ' · ' + new Date(entry.lastUsed).toLocaleDateString() : ''}
            </small>
          </span>
          <CaretRight className="destination-open" aria-hidden="true" />
        </button>
        <div className="destination-actions">
          <button
            className="icon"
            disabled={busy}
            aria-label={msg(entry.saved ? 'Rename' : 'Save')}
            data-tip={msg(entry.saved ? 'Rename' : 'Save')}
            onClick={() => setEditing({ ...entry, label: destinationTitle(entry) })}
          >
            <PencilSimple />
          </button>
          {current && (
            <button
              className="icon"
              disabled={busy}
              aria-label={msg('Disconnect')}
              data-tip={msg('Disconnect')}
              onClick={() => void servers.disconnect()}
            >
              <SignOut />
            </button>
          )}
          {destinations.some(d => d.address === entry.address) && (
            <button
              className="icon"
              disabled={busy}
              aria-label={msg('Remove')}
              data-tip={msg('Remove')}
              onClick={() => servers.remove(entry)}
            >
              <Trash />
            </button>
          )}
        </div>
      </div>
    );
  }

  const saved = destinations.filter(d => d.saved && d.address !== active?.address);
  const recent = destinations.filter(d => !d.saved && d.address !== active?.address);
  return (
    <section className="settings-view connect-view">
      <h1>{msg('Connect to a server')}</h1>
      {active && (
        <div className="form-section destination-list active-server">
          <h2>{msg('Open connected server')}</h2>
          {row(active)}
        </div>
      )}
      <form
        className="form-section server-address"
        onSubmit={event => {
          event.preventDefault();
          void connect(undefined, confirm === url.trim());
        }}
      >
        <div className="server-address-entry">
          <label htmlFor={addressId}>{msg('Server address or WebRTC invitation')}</label>
          <input
            id={addressId}
            required
            value={url}
            autoFocus={!active}
            autoComplete="off"
            inputMode="url"
            disabled={busy}
            placeholder="https://media.example.org"
            spellCheck={false}
            onChange={event => changeAddress(event.currentTarget.value)}
          />
          <button type="submit" disabled={busy || !url.trim()} className="btn primary">
            <Plug aria-hidden="true" />
            {msg(busy ? 'Connecting…' : confirm ? 'Continue' : share ? 'Join via WebRTC' : 'Connect')}
          </button>
        </div>
        {url.trim() && (
          <div className="server-address-details">
            <label>
              {msg('Connection name')}
              <input
                value={name}
                autoComplete="off"
                disabled={busy}
                maxLength={80}
                placeholder={share ? 'WebRTC · …' + serverAddress(share).slice(-8) : msg('Server')}
                onChange={event => {
                  setName(event.target.value);
                  if (event.target.value.trim()) setSave(true);
                }}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={save}
                disabled={busy}
                onChange={event => setSave(event.target.checked)}
              />
              {msg(share ? 'Save this invitation on this device' : 'Save to saved servers')}
            </label>
          </div>
        )}
        {confirm && (
          <p role="alert">
            {msg('This LAN connection is not encrypted. Only continue on a network you trust.')}
          </p>
        )}
        {error && <p role="alert">{msg(error)}</p>}
      </form>
      {saved.length > 0 && (
        <div className="form-section destination-list">
          <h2>{msg('Saved servers')}</h2>
          {saved.map(row)}
        </div>
      )}
      {recent.length > 0 && (
        <div className="form-section destination-list">
          <h2>{msg('Recent servers')}</h2>
          {recent.map(row)}
        </div>
      )}
    </section>
  );
}

export function Manage({ servers }: { servers: ServerList }) {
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
  async function run(action: string, quiet = false, openAfterStart = false) {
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
      if (openAfterStart && result.current) {
        await servers.open({ identity: result.current.identity, address: result.current.url });
      }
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
                  <button
                    className="btn primary"
                    disabled={disabled || servers.busy}
                    onClick={() =>
                      void servers
                        .open({ identity: current.identity, address: current.url })
                        .catch(reason => setError(String(reason)))
                    }
                  >
                    {msg(servers.busy ? 'Connecting…' : 'Connect')}
                  </button>
                </div>
              ) : (
                <div className="actions">
                  <button
                    className="btn"
                    disabled={disabled || planned || Number(port) > 65535}
                    onClick={() => void run('start')}
                  >
                    <Power />
                    {msg('Start server')}
                  </button>
                  <button
                    className="btn primary"
                    disabled={disabled || planned || servers.busy || Number(port) > 65535}
                    onClick={() => void run('start', false, true)}
                  >
                    <Plug />
                    {msg('Start and connect')}
                  </button>
                </div>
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
