import { useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Input, Modal, TextArea } from '@heroui/react';
import { Broadcast, CheckCircle, ClipboardText, Clock, FileText, GlobeSimpleX, LinkSimple, LockSimple, MagnifyingGlass, MinusCircle, PencilSimple, Play, Playlist, Plus, Pulse, Question, Stop, TagSimple, Television, Trash, UploadSimple, XCircle } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IPTV_MAX_BYTES, type IptvChannelInfo, type IptvCheckResult, type IptvGuide, type IptvImport, type IptvPolicyBlock, type IptvSourceInfo, type IptvStream } from '@virelo/core/iptv';
import { t, useLocale } from '@edition/i18n';
import { ConfirmationDialog } from './ConfirmationDialog';
import { Select } from './Select';
import { LiveTvPlayback } from './LiveTvPlayback';
import { PlayerActionMenu } from './PlayerActionMenu';
import { MediaEmptyState } from './MediaEmptyState';
import { ControlTooltip } from './TooltipButton';
import { usePlaybackDock } from './PlaybackDock';
import { useIptvChecks } from '../hooks/useIptvChecks';
import { useCompactDialog } from '../hooks/useCompactDialog';
import type { ContextMenuPosition } from '../utils/context-menu';
import './LiveTv.css';

export type LiveTvService = {
  subscribe?: (notify:(id:string|null)=>void)=>()=>void;
  sources: () => Promise<IptvSourceInfo[]>;
  channels: (id:string) => Promise<IptvGuide>;
  add: (input:IptvImport) => Promise<IptvSourceInfo>;
  stream: (id:string) => Promise<IptvStream>;
  updateStream: (id:string,input:IptvStream) => Promise<IptvSourceInfo>;
  remove: (id:string) => Promise<unknown>;
  check: (id:string,index:number,signal:AbortSignal) => Promise<IptvCheckResult>;
  play: (id:string,index:number) => Promise<{url:string;release?:()=>void;readPolicyBlock?:()=>Promise<IptvPolicyBlock|null>}>;
};
const importModes = [
  {value:'url',label:'Playlist link',Icon:LinkSimple},
  {value:'stream',label:'Stream link',Icon:Broadcast},
  {value:'file',label:'File',Icon:FileText},
  {value:'paste',label:'Paste text',Icon:ClipboardText}
] as const;
type ImportMode = (typeof importModes)[number]['value'];
type PlaylistInput = IptvImport & { file?:File };
const pageSize = 100;
const emptyChannels: IptvChannelInfo[] = [];
const emptyChecks:ReadonlyMap<number,IptvCheckResult>=new Map();
type GuideState={channels:IptvChannelInfo[];results:ReadonlyMap<number,IptvCheckResult>;lastCheckedAt:number};
const channelName = (entry:IptvChannelInfo,index:number) => entry.name || t("Channel {count}",{count:index+1});

function statusLabels() {
  return {
    all:t("All statuses"),playing:t("Playing"),responding:t("Responding"),unavailable:t("Unavailable"),
    unconfirmed:t("Could not confirm"),'not-allowed':t("Not allowed"),'dns-blocked':t("DNS blocked"),unchecked:t("Not checked")
  };
}
type StatusFilter=keyof ReturnType<typeof statusLabels>;
const statusIcons = {all:Broadcast,playing:Play,responding:CheckCircle,unavailable:XCircle,unconfirmed:Question,'not-allowed':LockSimple,'dns-blocked':GlobeSimpleX,unchecked:MinusCircle};
const groupIcon = <TagSimple/>;

export function LiveTv({service,settingsLink}:{service:LiveTvService;settingsLink?:ReactNode}) {
  const locale = useLocale(), id = useId();
  const playback=usePlaybackDock(), minimized=playback?.minimized;
  const client = useQueryClient();
  const screen = useRef<HTMLElement>(null), guide = useRef<HTMLUListElement>(null);
  const [selected,setSelected] = useState<string|null>(null), [tuned,setTuned] = useState<number|null>(null);
  const [playing,setPlaying] = useState(false);
  const [search,setSearch] = useState(''), [group,setGroup] = useState(''), [limit,setLimit] = useState(pageSize);
  const [statusFilter,setStatusFilter] = useState<StatusFilter>('all');
  const query = useDeferredValue(search.trim().toLocaleLowerCase());
  const [adding,setAdding] = useState(false);
  const [editing,setEditing] = useState<{id:string;anchor:HTMLElement|null;inMenu:boolean}|null>(null);
  const [menu,setMenu] = useState<{position:ContextMenuPosition;anchor:HTMLElement|null;index:number;label:string}|null>(null);
  const compact = useCompactDialog();
  const importTrigger = useRef<HTMLButtonElement>(null);
  const [firstCheck,setFirstCheck] = useState<string|null>(null);
  const sources = useQuery({queryKey:['iptv-sources'],queryFn:service.sources});
  const source = sources.data?.find(item => item.id === selected) ?? sources.data?.[0];
  const sourceId=source?.id;
  const publishChecks=useCallback((id:string,updates:ReadonlyMap<number,IptvCheckResult>)=>{
    client.setQueryData<GuideState>(['iptv-channels',id],previous=>{
      if(!previous)return previous;
      const results=new Map(previous.results);
      let lastCheckedAt=previous.lastCheckedAt;
      for(const [index,result] of updates){
        if(!result.checkedAt&&results.get(index)?.checkedAt)continue;
        results.set(index,result);
        lastCheckedAt=Math.max(lastCheckedAt,result.checkedAt??0);
      }
      return {...previous,results,lastCheckedAt};
    });
  },[client]);
  const checks = useIptvChecks(sourceId,service.check,publishChecks);
  const runChecks=checks.run;
  const dateFormat=useMemo(()=>new Intl.DateTimeFormat(locale,{dateStyle:'short',timeStyle:'short'}),[locale]);
  const statuses = useMemo(statusLabels,[locale]);
  const statusOptions = useMemo(() => (Object.keys(statuses) as StatusFilter[]).map(value => {
    const Icon = statusIcons[value];
    return {value,label:statuses[value],icon:<Icon/>};
  }),[statuses]);
  const channels = useQuery({queryKey:['iptv-channels',sourceId],enabled:Boolean(sourceId),refetchOnWindowFocus:false,queryFn:async ():Promise<GuideState>=>{
    const {channels,checks}=await service.channels(sourceId!);
    const results=new Map<number,IptvCheckResult>();
    let lastCheckedAt=0;
    for(const result of checks){results.set(result.index,result);lastCheckedAt=Math.max(lastCheckedAt,result.checkedAt);}
    return {channels,results,lastCheckedAt};
  }});
  const list = channels.data?.channels ?? emptyChannels;
  const results = channels.data?.results ?? emptyChecks;
  const lastChecked = channels.data?.lastCheckedAt ? new Date(channels.data.lastCheckedAt) : null;
  const active = tuned === null ? undefined : list[tuned];
  const editable = list.length===1;
  const stream = useQuery({queryKey:['iptv-stream',editing?.id],queryFn:()=>service.stream(editing!.id),enabled:Boolean(editing),retry:false,gcTime:0});
  const update = useMutation({mutationFn:({name,streamUrl}:PlaylistInput) => {
    checks.cancel();
    return service.updateStream(editing!.id,{name,streamUrl:streamUrl??''});
  },onSuccess:async result=>{
    playback?.onStopped();
    setPlaying(false);
    setTuned(null);
    await Promise.all([
      client.invalidateQueries({queryKey:['iptv-channels',result.id]}),
      client.invalidateQueries({queryKey:['iptv-sources']})
    ]);
    editing?.anchor?.focus({preventScroll:true});
    choose(result.id,true);
  }});
  const add = useMutation({mutationFn:async ({file,...input}:PlaylistInput) => {
    if (!file) return service.add(input);
    if (file.size>IPTV_MAX_BYTES) throw new Error('This playlist is too large.');
    let text:string;
    try { text=await file.text(); }
    catch { throw new Error('Could not read this playlist.'); }
    return service.add({...input,text});
  },onSuccess:async result => {
    await client.invalidateQueries({queryKey:['iptv-sources']});
    choose(result.id,true); closeImport();
  }});

  const playlists = useMemo(() => (sources.data ?? []).map(item => ({value:item.id,label:item.name})),[sources.data]);
  const groups = useMemo(() => [
    {value:'',label:t("All groups"),icon:groupIcon},
    ...[...new Set(list.flatMap(entry=>entry.groups))].sort((a,b) => a.localeCompare(b,locale)).map(value => ({value,label:value,icon:groupIcon}))
  ],[list,locale]);
  const matches = useMemo(() => list.flatMap((item,index) => {
    const label = channelName(item,index);
    return (!group || item.groups.includes(group)) && (!query || label.toLocaleLowerCase().includes(query)) ? [{index,label}] : [];
  }),[list,group,query,locale]);
  const visible = useMemo(() => statusFilter==='all'?matches:matches.filter(({index})=>
    (playing&&index===tuned?'playing':results.get(index)?.status??'unchecked')===statusFilter),
    [matches,statusFilter,results,playing,tuned]);
  const unchecked = useMemo(() => visible.filter(({index})=>!results.has(index)),[visible,results]);

  useEffect(() => { if (guide.current) guide.current.scrollTop = 0; },[sourceId,group,query,statusFilter]);
  useEffect(()=>{
    if(!sourceId||firstCheck!==sourceId||!list.length)return;
    setFirstCheck(null);
    void runChecks(list.map((_,index)=>index));
  },[firstCheck,sourceId,list,runChecks]);

  function choose(next:string|null,checkNew=false) {
    checks.cancel();
    setMenu(null);
    setEditing(null);
    playback?.onStopped();
    setPlaying(false);
    setFirstCheck(checkNew?next:null);
    setSelected(next); setTuned(null); setSearch(''); setGroup(''); setStatusFilter('all'); setLimit(pageSize);
  }
  useEffect(()=>service.subscribe?.(changedId=>{
    if(changedId===null||changedId===sourceId)choose(sourceId??null);
    // A new UUID may sort before the implicit first playlist. Keep the
    // current channel bound to its original source when another device adds one.
    else if(sourceId)setSelected(current=>current??sourceId);
    void client.invalidateQueries({queryKey:['iptv-sources']});
    void client.invalidateQueries({queryKey:changedId===null?['iptv-channels']:['iptv-channels',changedId]});
  }),[service,client,sourceId]);
  function checkMatches() {
    if(checks.running){checks.cancel();return;}
    void checks.run((unchecked.length?unchecked:visible).map(({index})=>index));
  }
  function tune(index:number, pointer:boolean) {
    if(index!==tuned){playback?.onStopped();setPlaying(false);}
    setTuned(index);
    if (pointer && (screen.current?.parentElement?.clientWidth ?? Infinity) <= 720)
      window.requestAnimationFrame(() => screen.current?.scrollIntoView({block:'nearest',behavior:'instant'}));
  }

  function closeImport() {
    const panel = document.getElementById(importId);
    if (!compact && (panel?.contains(document.activeElement) || document.activeElement===document.body))
      importTrigger.current?.focus({preventScroll:true});
    setAdding(false);
  }
  function changeAdding(open:boolean) {
    if (add.isPending || update.isPending) return;
    add.reset();
    if (open) { setMenu(null); setEditing(null); setAdding(true); }
    else closeImport();
  }
  function editStream(anchor:HTMLElement|null,inMenu:boolean) {
    if(!sourceId || !editable || add.isPending || update.isPending) return;
    setAdding(false);
    update.reset();
    setEditing({id:sourceId,anchor,inMenu});
  }
  function closeEdit() {
    if(!update.isPending)setEditing(null);
  }

  const canAdd = !sources.isPending && !sources.isError;
  const importId = id+'-import';
  const editId=id+'-edit';
  const menuEditing=Boolean(editing?.inMenu);
  const editForm=editing&&(stream.data ?
    <PlaylistImport key={editing.id} id={editId} compact={!menuEditing} inMenu={menuEditing} editing={stream.data} pending={update.isPending} error={update.error}
      onImport={input=>update.mutate(input)} onCancel={closeEdit}/>
    : <div className="live-tv-notice">
      <p role={stream.isError?'alert':'status'}>{stream.isError?t(stream.error.message):t("Loading…")}</p>
      <Button variant="secondary" onPress={closeEdit}>{t("Cancel")}</Button>
    </div>);
  const checkLabel = checks.running?t("Cancel checks"):!visible.length||unchecked.length?t("Check channels"):t("Recheck channels");
  return <div className="content-view live-tv" data-import-open={!minimized && ((compact && adding) || Boolean(editing && !menuEditing && stream.data)) || undefined}>
    {!minimized && <header className="content-heading">
      <div><h1>{t("Live TV")}</h1><p>{t("Watch channels from your own M3U or M3U8 playlists.")}</p>
        {settingsLink&&<div className="live-tv-settings-link">{settingsLink}</div>}</div>
      {canAdd && <ControlTooltip tooltip={t("Add playlist")} isDisabled={adding}>
        <Button ref={importTrigger} variant="secondary" aria-expanded={adding}
          aria-haspopup={compact?'dialog':undefined} aria-controls={adding?importId:undefined} onPress={() => changeAdding(!adding)}>
          <Plus size={18} aria-hidden="true"/>{t("Add playlist")}
        </Button>
      </ControlTooltip>}
    </header>}
    <div className="live-tv-body">
    {!minimized && adding && <PlaylistImport id={importId} compact={compact} pending={add.isPending} error={add.error}
      onImport={input => add.mutate(input)} onCancel={() => changeAdding(false)}/>}
    {!minimized && !menuEditing && editForm}
    <div className="live-tv-content">
    {!minimized && <>
    {sources.isPending && <p role="status" className="live-tv-message">{t("Loading…")}</p>}
    {sources.isError && <div className="live-tv-notice" role="alert"><p>{t(sources.error.message)}</p><Button variant="secondary" onPress={() => void sources.refetch()}>{t("Try again")}</Button></div>}
    {canAdd && !source && <MediaEmptyState fill kind="live-tv" title={t("No playlists yet")}/>}
    </>}
    {source && <div className="live-tv-grid">
      {!minimized && <section className="live-tv-directory" aria-labelledby={id+'-channels'}>
        <div className="live-tv-directory-head">
          <div className="live-tv-directory-title">
            <div className="live-tv-directory-meta"><h2 id={id+'-channels'}>{t("Channels")}</h2>
              {channels.data && <span className="live-tv-channel-count">
                <span aria-hidden="true">{visible.length.toLocaleString(locale)}</span>
                <span className="sr-only">{t("{count} channels",{count:visible.length})}</span>
              </span>}
            </div>
            <div className="live-tv-check-tools">
              {checks.progress && <span className="live-tv-check-progress" role="progressbar" aria-label={t("Checking…")}
                aria-valuemin={0} aria-valuemax={checks.progress.total} aria-valuenow={checks.progress.completed}>
                {checks.progress.completed.toLocaleString(locale)} / {checks.progress.total.toLocaleString(locale)}
              </span>}
              <Button variant="ghost" isIconOnly className="live-tv-check-button" aria-label={checkLabel} data-checking={checks.running || undefined}
                render={props=><button {...props} title={checkLabel}/>}
                aria-describedby={id+'-check-help'} isDisabled={!visible.length&&!checks.running} onPress={checkMatches}>
                {checks.running?<Stop size={18} weight="fill" aria-hidden="true"/>:<Pulse size={18} aria-hidden="true"/>}
              </Button>
              <span className="sr-only" id={id+'-check-help'}>{t("Checks all matching channels, including channels not yet shown, without starting playback.")}</span>
            </div>
          </div>
          <div className="live-tv-source" data-editable={editable || undefined}>
            <Select label={t("Playlist")} icon={<Playlist/>} value={source.id} options={playlists} onChange={choose}/>
            {editable && <Button variant="ghost" isIconOnly aria-label={t("Edit stream")}
              render={props=><button {...props} title={t("Edit stream")}/>}
              onPress={event=>{
                if(!(event.target instanceof HTMLElement)||add.isPending||update.isPending)return;
                if(!compact){
                  const {left,top,height}=event.target.getBoundingClientRect();
                  setMenu({index:0,label:channelName(list[0],0),anchor:event.target,position:{x:left,y:top+height/2,keyboard:event.pointerType==='keyboard'}});
                }
                editStream(event.target,!compact);
              }}>
              <PencilSimple size={17} aria-hidden="true"/>
            </Button>}
            <ConfirmationDialog key={source.id} triggerLabel={t("Remove playlist")} triggerIcon={<Trash size={17} aria-hidden="true"/>} triggerIconOnly triggerVariant="ghost"
              title={t("Remove playlist?")} confirmLabel={t("Remove playlist")}
              onConfirm={async () => { await service.remove(source.id); choose(null); await client.invalidateQueries({queryKey:['iptv-sources']}); }}>
              <p>{source.name}</p>
            </ConfirmationDialog>
          </div>
          <div className="live-tv-search">
            <MagnifyingGlass size={18} aria-hidden="true"/>
            <Input aria-label={t("Search channels")} placeholder={t("Search channels")} inputMode="search" value={search} spellCheck={false} autoComplete="off"
              onChange={event => { setSearch(event.currentTarget.value); setLimit(pageSize); }}/>
          </div>
          <div className="live-tv-filters">
            {groups.length > 1 && <Select label={t("Channel group")} icon={groupIcon} className={group?'live-tv-filter-active':undefined}
              value={group} options={groups} onChange={value => { setGroup(value); setLimit(pageSize); }}/>}
            <Select label={t("Stream status")} icon={<Broadcast/>} className={statusFilter!=='all'?'live-tv-filter-active':undefined}
              value={statusFilter} options={statusOptions} onChange={value => { setStatusFilter(value as StatusFilter); setLimit(pageSize); }}/>
          </div>
          {lastChecked && <div className="live-tv-checked">
            <Clock size={14} aria-hidden="true"/>
            <time dateTime={lastChecked.toISOString()}>{t("Last checked: {value0}",{value0:dateFormat.format(lastChecked)})}</time>
          </div>}
        </div>
        {channels.isPending && <p className="live-tv-message" role="status">{t("Loading…")}</p>}
        {channels.isError && <div className="live-tv-notice" role="alert"><p>{t(channels.error.message)}</p><Button variant="secondary" onPress={() => void channels.refetch()}>{t("Try again")}</Button></div>}
        {channels.data && !visible.length && <p className="live-tv-message">{t("No matches")}</p>}
        <ul className="live-channels" ref={guide} tabIndex={visible.length?0:undefined} aria-label={t("Channels")}>
          {visible.slice(0,limit).map(({index,label}) => {
            const result=results.get(index), pending=checks.checking.has(index);
            const status=playing&&index===tuned?'playing':pending?'checking':result?.status??'unchecked';
            const text=status==='checking'?t("Checking…"):status==='responding'&&result?.status==='responding'?t("{value0} ms",{value0:result.milliseconds}):statuses[status];
            const collection=group?undefined:list[index].groups[0];
            return <li className="live-channel-row" data-tuned={tuned===index} key={index} onContextMenu={event=>{
              event.preventDefault();
              setMenu({index,label,position:{x:event.clientX,y:event.clientY},anchor:event.currentTarget.querySelector('button')});
            }}>
              <Button className="live-channel-play" variant="ghost" aria-label={label} aria-pressed={tuned===index} aria-keyshortcuts="Shift+F10"
                onKeyDown={event=>{
                  if(event.key!=='ContextMenu'&&!(event.shiftKey&&event.key==='F10'))return;
                  event.preventDefault();
                  const {left,top,height}=event.currentTarget.getBoundingClientRect();
                  setMenu({index,label,position:{x:left+24,y:top+height/2,keyboard:true},anchor:event.currentTarget});
                }} onPress={event => tune(index,event.pointerType!=='keyboard')}>
                <span className="live-channel-mark" aria-hidden="true"><Play size={15} weight={tuned===index?'fill':'regular'}/></span>
                <span className="live-channel-copy"><span>{label}</span>{collection && <small>{collection}</small>}</span>
              </Button>
              <Button className="live-channel-check" variant="ghost" data-status={status}
                aria-label={t("Check {value0}",{value0:label})+': '+text} aria-describedby={id+'-check-help'}
                aria-busy={pending} aria-disabled={checks.running||undefined} onPress={()=>void checks.run([index])}>
                <span className="live-channel-result">{status==='unchecked'?'—':text}</span>
              </Button>
            </li>;
          })}
        </ul>
        {menu && <PlayerActionMenu label={t("Channel actions")} position={menu.position} returnFocus={menu.anchor}
          onClose={()=>{setMenu(null);if(menuEditing)closeEdit();}}
          panel={menuEditing?{id:editId,label:t("Edit stream"),content:editForm,pending:update.isPending,onClose:closeEdit}:undefined}
          actions={[
          {label:t("Play"),icon:<Play/>,disabled:tuned===menu.index,action:(_,keyboard)=>tune(menu.index,!keyboard)},
          {label:t("Check {value0}",{value0:menu.label}),icon:<Pulse/>,disabled:checks.running,action:()=>void checks.run([menu.index])},
          ...(editable?[{label:t("Edit stream"),icon:<PencilSimple/>,controls:editId,expanded:menuEditing,
            action:()=>menuEditing?closeEdit():editStream(menu.anchor,true)}]:[])
        ]}/>}
        {visible.length > limit && <div className="live-tv-more"><Button variant="ghost" onPress={() => setLimit(value => value+pageSize)}>{t("Load more")}</Button></div>}
      </section>}
      <section className="live-tv-screen" aria-label={t("Live TV")} data-tuned={Boolean(active)} ref={screen}>
        {tuned !== null && active ? <>
          <LiveTvPlayback key={source.id+':'+tuned} title={channelName(active,tuned)} service={service} source={source.id} channel={tuned} onPlaybackChange={setPlaying}
            onClose={()=>{ setTuned(null); setPlaying(false); playback?.onStopped(); }}/>
          <div className="live-tv-channel-info"><h2>{channelName(active,tuned)}</h2>
            {active.groups.length > 0 && <p>{active.groups.join(', ')}</p>}
          </div>
        </> : <div className="live-tv-placeholder"><Television size={32} aria-hidden="true"/><p>{t("Choose a channel to watch.")}</p></div>}
      </section>
    </div>}
    </div>
    </div>
  </div>;
}

function PlaylistImport({id,compact,inMenu,editing,pending,error,onImport,onCancel}: {
  id:string; compact:boolean; inMenu?:boolean; editing?:IptvStream; pending:boolean; error:Error|null; onImport:(input:PlaylistInput)=>void; onCancel:()=>void
}) {
  const [mode,setMode] = useState<ImportMode>(editing?'stream':'url');
  const [name,setName] = useState(editing?.name??''), [url,setUrl] = useState(editing?.streamUrl??''), [paste,setPaste] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const inlinePanel = useRef<HTMLElement>(null);
  const [file,setFile] = useState<File|null>(null);
  const stream = mode==='stream';
  const titleId = id+'-title';
  const title=editing?t("Edit stream"):t("Add playlist");
  useLayoutEffect(() => { if(!compact) inlinePanel.current?.focus({preventScroll:!editing}); },[compact,editing]);
  const Fields = compact ? Modal.Body : 'div';
  const Actions = compact ? Modal.Footer : 'div';
  const submit = () => {
    const label = name.trim() || (mode==='file' ? file?.name.replace(/\.m3u8?$/i,'').slice(0,120) : undefined) || (stream?t("Live TV"):t("Playlist"));
    if (stream) { onImport({name:label,streamUrl:url.trim()}); return; }
    if (mode==='url') { onImport({name:label,url:url.trim()}); return; }
    if (mode==='paste') { onImport({name:label,text:paste}); return; }
    if (file) onImport({name:label,file});
  };

  const form = <form aria-labelledby={titleId} className="live-tv-import" onSubmit={event => { event.preventDefault(); if (!pending) submit(); }}>
    {inMenu && <h2 id={titleId} className="live-tv-edit-title">{title}</h2>}
    <Fields className="virelo-confirm-body live-tv-import-fields">
      {!editing && <div className="live-tv-modes" role="group" aria-label={t("Import from")}>
        {importModes.map(({value,label,Icon}) => <Button key={value} type="button" variant={mode===value?'secondary':'ghost'}
          aria-pressed={mode===value} isDisabled={pending} onPress={() => setMode(value)}>
          <Icon size={16} aria-hidden="true"/>{t(label)}
        </Button>)}
      </div>}
      <label className="live-tv-field"><span>{stream?t("Channel name"):t("Playlist name")}</span>
        <Input maxLength={120} value={name} readOnly={pending} onChange={event => setName(event.currentTarget.value)}/>
      </label>
      {mode==='url'||stream ? <label className="live-tv-field"><span>{stream?t("Stream link"):t("Playlist link")}</span>
        <Input type="url" value={url} maxLength={4096} required autoComplete="off" spellCheck={false} readOnly={pending}
          placeholder="https://" onChange={event => setUrl(event.currentTarget.value)}/>
      </label> : mode==='file' ? <div className="live-tv-file">
        <input ref={fileInput} type="file" accept=".m3u,.m3u8" hidden
          onChange={event => { const next=event.currentTarget.files?.[0]; if (next) setFile(next); event.currentTarget.value=''; }}/>
        <Button variant="secondary" isDisabled={pending} onPress={() => fileInput.current?.click()}><UploadSimple size={18} aria-hidden="true"/>{t("Playlist file")}</Button>
        {file && <span>{file.name}</span>}
      </div> : <label className="live-tv-field"><span>{t("Playlist text")}</span>
        <TextArea rows={4} value={paste} maxLength={IPTV_MAX_BYTES} required spellCheck={false} readOnly={pending} onChange={event => setPaste(event.currentTarget.value)}/>
      </label>}
      {error && <p className="error-copy" role="alert">{t(error.message)}</p>}
    </Fields>
    <Actions className="virelo-confirm-footer">
      <Button type="button" variant="secondary" isDisabled={pending} onPress={onCancel}>{t("Cancel")}</Button>
      <Button type="submit" isPending={pending} isDisabled={pending || (mode==='file'&&!file)}>{editing?t("Save"):stream?t("Add stream"):t("Add playlist")}</Button>
    </Actions>
  </form>;
  if (inMenu) return form;
  return compact ?
    <Modal.Backdrop isOpen onOpenChange={open => { if (!open) onCancel(); }}
      className="virelo-confirm-backdrop live-tv-import-backdrop" isDismissable={!pending} isKeyboardDismissDisabled={pending}>
      <Modal.Container className="virelo-confirm-container" placement="center" size="sm" scroll="inside">
        <Modal.Dialog id={id} className="virelo-confirm-dialog live-tv-import-dialog" aria-labelledby={titleId}>
          <Modal.Header className="virelo-confirm-header">
            <Modal.Heading id={titleId} className="virelo-confirm-title">{title}</Modal.Heading>
          </Modal.Header>
          {form}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop> :
    <section id={id} ref={inlinePanel} tabIndex={-1} className="live-tv-import-inline" aria-labelledby={titleId}
      onKeyDown={event => {
        if(event.key==='Escape' && !event.nativeEvent.isComposing && !pending) {
          event.stopPropagation(); event.preventDefault(); onCancel();
        }
      }}>
      <h2 id={titleId}>{title}</h2>
      {form}
    </section>;
}
