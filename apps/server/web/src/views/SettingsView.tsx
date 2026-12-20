import { accountSection } from '@virelo/web-ui/components/AccountManager.tsx';
import { Trans } from '@virelo/web-ui/i18n/Trans.tsx';
import { t, useLocale } from '../i18n';
import { PageSkeleton } from '@virelo/web-ui/components/PageSkeleton.tsx';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { Button, Switch, TextArea } from '@heroui/react';
import { ArrowLeft, Broadcast, CheckCircle, Database, ImageSquare, ShieldCheck, SlidersHorizontal, TerminalWindow, WarningCircle } from '@phosphor-icons/react';
import { api } from '../api';
import { LibrarySettings } from '../components/LibrarySettings';
import { Select } from '@virelo/web-ui/components/Select.tsx';
import { SettingsNavigation, settingsItems } from '@virelo/web-ui/components/SettingsNavigation.tsx';
import { ShortsLibrarySettings } from '@virelo/web-ui/components/ShortsLibrarySettings.tsx';
import { AboutSettings } from '@virelo/web-ui/components/AboutSettings.tsx';
import { LibraryContentsSetting } from '@virelo/web-ui/components/LibraryContentsSetting.tsx';
import { ConfirmationDialog } from '@virelo/web-ui/components/ConfirmationDialog.tsx';
import { QueueLayoutSetting } from '@virelo/web-ui/components/QueueLayoutSetting.tsx';
import { AppearanceSettings } from '../components/AppearanceSettings';
import { VolumeLevelingSetting } from '@virelo/web-ui/components/VolumeLevelingSetting.tsx';
import { PreviewSetting } from '@virelo/web-ui/components/PreviewSetting.tsx';
import { SharingSettings } from '@virelo/web-ui/components/ShareButton.tsx';
import type { QueueBehavior, Settings } from '../types';
import { useAccount } from '../components/AccountSession';
import { AccountManager, AccountProfile } from '../components/AccountSettings';
import { ActivityView, AdminSettings } from '../components/AccountAdministration';
import { DataManagement } from '../components/DataManagement';
import { ServerManagement } from '../components/ServerManagement';
import { CustomCommandSettings } from '../components/CustomCommandSettings';
import { AnnouncementSettings } from '../components/Notifications';
import { Megaphone } from '@phosphor-icons/react';

const settingsSections = [
  settingsItems.account,
  settingsItems.libraries,
  settingsItems.playback,
  settingsItems.appearance,
  settingsItems.sharing,
  { id:'tools', label:'Advanced', description:'Media tool availability', icon:SlidersHorizontal, group:'General' },
  settingsItems.about,
  accountSection,
  settingsItems.activity,
  { id:'announcements', label:'Announcements', description:'Send messages to server users', icon:Megaphone, group:'Admin' },
  { id:'admin', label:'Admin', description:'Network access and monitoring', icon:ShieldCheck, group:'Admin' },
  { id:'server', label:'Server', description:'Address, port, and server controls', icon:TerminalWindow, group:'Admin' },
  { id:'network', label:'Metadata', description:'Titles, posters and artwork', icon:ImageSquare, group:'Admin' },
  { id:'live-tv', label:'Live TV', description:'Allowed Live TV sources', icon:Broadcast, group:'Admin' },
  settingsItems.shorts,
  { id:'data', label:'Data management', description:'Storage usage and playback cache', icon:Database, group:'Admin' },
  { id:'commands', label:'External tools', description:'Custom commands on this PC', icon:TerminalWindow, group:'Admin' },
] as const;
const QUEUE_OPTIONS = [
  { value: 'auto', label: 'Auto next, stop at end' },
  { value: 'loop', label: 'Auto next, loop folder' },
  { value: 'manual', label: 'Manual next only' }
];
const sectionFields: Record<string, readonly (keyof Settings)[]> = {
  network:['externalMetadataEnabled','externalImagesEnabled'],
  playback:['queueBehavior','queueResumePosition'], shorts:['shortsIncludeLandscapes','shortsResumePosition']
};
export function SettingsView(){
  useLocale();
  const session=useAccount();
  const isAdmin=Boolean(session?.user.isAdmin);
  const sections=settingsSections.filter(section=>section.id==='commands'?isAdmin&&session?.localAccess:isAdmin||['account','appearance','libraries','playback','sharing','tools','about'].includes(section.id));
  const hash=useLocation({select:location=>location.hash});
  const navigate=useNavigate();
  const selectedSection=sections.find(section=>section.id===hash)?.id;
  const activeSection=selectedSection??'account';
  const mobileDetail=Boolean(selectedSection);
  const client=useQueryClient();
  const settingsQuery=useQuery({queryKey:['settings'],queryFn:api.settings});
  const health=useQuery({queryKey:['health'],queryFn:async()=>{const r=await fetch('/api/health');if(!r.ok)throw new Error('Could not check media tools');return r.json() as Promise<{ffmpeg:boolean;ffprobe:boolean}>;}});
  const [form,setForm]=useState<Settings|null>(null);
  const openSection=(id:string)=>{
    void navigate({to:'/settings',hash:id});
    if(window.matchMedia('(max-width: 900px)').matches) window.requestAnimationFrame(()=>document.querySelector<HTMLElement>(`#settings-title-${id}`)?.focus());
  };
  const closeSection=()=>{
    void navigate({to:'/settings',hash:''});
    window.requestAnimationFrame(()=>document.getElementById(`settings-nav-${activeSection}`)?.focus());
  };
  // A returning tab can have newer server settings and unsaved local edits.
  const previousSettings=useRef<Settings | undefined>(undefined);
  useEffect(()=>{
    const latest=settingsQuery.data;
    if (!latest) return;
    const previous=previousSettings.current;
    previousSettings.current=latest;
    setForm(current=>{
      if (!current || !previous) return latest;
      return Object.fromEntries(Object.entries(latest).map(([key,value])=>{
        const field=key as keyof Settings;
        return [field,current[field]===previous[field] ? value : current[field]];
      })) as Settings;
    });
  },[settingsQuery.data]);
  const save=useMutation({mutationFn:api.saveSettings,onMutate:()=>settingsQuery.data,onSuccess:(data,submitted,previous)=>{
    setForm(current=>current?Object.fromEntries(Object.entries(data).map(([key,value])=>{
      const field=key as keyof Settings;
      return [field,current[field]===previous?.[field]||(field in submitted&&current[field]===submitted[field])?value:current[field]];
    })) as Settings:data);
    client.setQueryData(['settings'],data);
    if('shortsIncludeLandscapes' in submitted)void client.invalidateQueries({queryKey:['shorts']});
  }});
  const clearMetadata=useMutation({mutationFn:api.clearAllMetadata,onSuccess:()=>client.invalidateQueries({predicate:(query)=>['home','media','related','shorts','watch-queue','queue','search'].includes(String(query.queryKey[0]))})});
  if(!form)return <PageSkeleton kind="settings" />;
  const changes=Object.fromEntries((sectionFields[activeSection]??[]).filter(key=>form[key]!==settingsQuery.data?.[key]).map(key=>[key,form[key]]));
  const hasChanges=Object.keys(changes).length>0;
  const saveAction=isAdmin&&<div className="settings-section-actions"><Button isPending={save.isPending} isDisabled={!hasChanges} onPress={()=>save.mutate(changes)}>{t("Save settings")}</Button><span aria-live="polite">{save.isSuccess&&!hasChanges&&sectionFields[activeSection]?.some(key=>key in save.variables)&&<span className="settings-saved"><CheckCircle/> {t("Saved")}</span>}</span>{save.error&&sectionFields[activeSection]?.some(key=>key in save.variables)&&<p className="error-copy" role="alert">{t(save.error.message)}</p>}</div>;
  return <div className={`content-view settings-view${mobileDetail?' settings-detail-open':''}`}>
    <header className="settings-heading"><h1>{t("Settings")}</h1></header>

    <div className="settings-layout">
      <SettingsNavigation sections={sections} activeSection={activeSection} detailOpen={mobileDetail} onSelect={openSection}/>

      <div className="settings-content">
        <button type="button" className="settings-back" onClick={closeSection}><ArrowLeft aria-hidden="true"/> {t("All settings")}</button>
        {activeSection==='appearance'&&<AppearanceSettings/>}
        {activeSection==='about'&&<AboutSettings/>}
        {activeSection==='account'&&<div id="settings-panel-account" className="settings-card settings-section"><AccountProfile/></div>}
        {activeSection==='accounts'&&isAdmin&&<div id="settings-panel-accounts" className="settings-card settings-section"><AccountManager/></div>}
        {activeSection==='admin'&&isAdmin&&<AdminSettings/>}
        {activeSection==='live-tv'&&isAdmin&&<LiveTvSettings/>}
        {activeSection==='server'&&isAdmin&&<ServerManagement/>}
        {activeSection==='sharing'&&<SharingSettings addresses={api.shareAddresses} onSetup={isAdmin&&session?.localAccess?()=>openSection('server'):undefined}/>}
        {activeSection==='announcements'&&isAdmin&&<AnnouncementSettings/>}
        {activeSection==='activity'&&isAdmin&&<section id="settings-panel-activity" className="settings-card settings-section" aria-labelledby="settings-title-activity"><div className="settings-card-head"><div><h2 id="settings-title-activity" tabIndex={-1}>{t("Activity")}</h2></div></div><ActivityView/></section>}
        {activeSection==='data'&&isAdmin&&<DataManagement/>}
        {activeSection==='commands'&&isAdmin&&session?.localAccess&&<CustomCommandSettings/>}
        {activeSection==='libraries'&&<section id="settings-panel-libraries" className="settings-card settings-section" aria-labelledby="settings-title-libraries">
          <div className="settings-card-head"><div><h2 id="settings-title-libraries" tabIndex={-1}>{t("Libraries")}</h2><p>{t("Manage the folders Virelo scans for media.")}</p></div></div>
          <LibraryContentsSetting/>
          <LibrarySettings scanSettingsPending={save.isPending}>
            {isAdmin&&<>
              <SettingSwitch checked={save.isPending?(save.variables.audioAnalysisEnabled??form.audioAnalysisEnabled):form.audioAnalysisEnabled} disabled={save.isPending} onChange={v=>save.mutate({audioAnalysisEnabled:v})} title={t("Analyze audio during scans")} description={t("Measure loudness for more consistent playback. Scans take longer.")}/>
              <SettingSwitch checked={save.isPending?(save.variables.libraryWatchEnabled??form.libraryWatchEnabled):form.libraryWatchEnabled} disabled={save.isPending} onChange={v=>save.mutate({libraryWatchEnabled:v})} title={t("Watch local folders")} description={t("Monitor configured folders and scan when files change.")}/>
              {save.error&&('audioAnalysisEnabled' in save.variables||'libraryWatchEnabled' in save.variables)&&<div className="settings-section-actions"><p className="error-copy" role="alert">{t(save.error.message)}</p><Button variant="secondary" onPress={()=>save.mutate(save.variables)}>{t("Try again")}</Button></div>}
            </>}
          </LibrarySettings>
        </section>}

        {activeSection==='network'&&<section id="settings-panel-network" className="settings-card settings-section" aria-labelledby="settings-title-network">
          <div className="settings-card-head"><div><h2 id="settings-title-network" tabIndex={-1}>{t("Metadata")}</h2><p>{t("Choose how Virelo matches your videos and finds artwork.")}</p></div></div>
          <SettingSwitch checked={form.externalMetadataEnabled} onChange={(v)=>setForm({...form,externalMetadataEnabled:v})} title={t("Fetch online metadata across libraries")} description={t("Match titles, descriptions, genres and release years during scans for libraries that allow it. Turning this off pauses fetching without clearing existing matches.")}/>
          <SettingSwitch checked={form.externalImagesEnabled} disabled={!form.externalMetadataEnabled} onChange={(v)=>setForm({...form,externalImagesEnabled:v})} title={t("Posters and artwork")} description={t("Replace generated thumbnails with posters, backdrops and episode images.")}/>
          {saveAction}
          <div className="setting-row settings-action-row"><div className="setting-copy"><div><strong>{t("Clear all metadata")}</strong><p>{t("Reset titles and remove matched descriptions and artwork from every added library. Videos, generated thumbnails, favorites and watch progress stay intact. Existing videos will not be automatically matched again.")}</p></div></div><ConfirmationDialog triggerLabel={t("Clear all metadata")} title={t("Clear all metadata?")} confirmLabel={t("Clear metadata")} onConfirm={()=>clearMetadata.mutateAsync()}><p><Trans message="Clear matched titles, descriptions and artwork from {value0}. Titles will return to filenames." values={{value0:<strong>{t("every added library, including hidden libraries")}</strong>}}/></p><p>{t("Your videos, generated thumbnails, favorites and watch progress will stay intact.")}</p><p>{t("Existing videos will not be automatically matched again.")}</p></ConfirmationDialog></div>
          <div role="status">{clearMetadata.isSuccess&&<p><Trans message="Metadata cleared for {value0} videos." values={{value0:clearMetadata.data.cleared}}/></p>}</div>
        </section>}

        {activeSection==='playback'&&<section id="settings-panel-playback" className="settings-card settings-section" aria-labelledby="settings-title-playback">
          <div className="settings-card-head"><div><h2 id="settings-title-playback" tabIndex={-1}>{t("Playback")}</h2><p>{t("Choose what happens when a video ends in a folder queue.")}</p></div></div>
          <QueueLayoutSetting/>
          <VolumeLevelingSetting/>
          <PreviewSetting/>
          {isAdmin&&<div className="setting-row"><div className="setting-copy"><div><strong>{t("Queue advance")}</strong><p>{t("Auto-advance, loop, or manually step through the folder.")}</p></div></div>
            <Select className="settings-picker" label={t("Queue advance")} value={form.queueBehavior} options={QUEUE_OPTIONS.map(option=>({...option,label:t(option.label)}))} align="end" onChange={(value)=>setForm({...form,queueBehavior:value as QueueBehavior})}/></div>}
          {isAdmin&&<SettingSwitch checked={form.queueResumePosition} onChange={v=>setForm({...form,queueResumePosition:v})} title={t("Resume watched positions during autoplay")} description={t("When the queue advances automatically, resume each video's saved position. Turn off to start from the beginning.")}/>}
          {saveAction}
        </section>}

        {activeSection==='shorts'&&<section id="settings-panel-shorts" className="settings-card settings-section" aria-labelledby="settings-title-shorts">
          <div className="settings-card-head"><div><h2 id="settings-title-shorts" tabIndex={-1}>{t("Shorts")}</h2><p>{t("Choose which videos appear in the vertical feed.")}</p></div></div>
          <SettingSwitch checked={form.shortsIncludeLandscapes} onChange={(v)=>setForm({...form,shortsIncludeLandscapes:v})} title={t("Include landscape videos")} description={t("Add landscape videos with known dimensions to the Shorts feed.")}/>
          <SettingSwitch checked={form.shortsResumePosition} onChange={v=>setForm({...form,shortsResumePosition:v})} title={t("Resume videos in Shorts")} description={t("Continue from the saved position instead of starting from the beginning.")}/>
          {saveAction}
          <ShortsLibrarySettings load={api.libraries} save={api.setShortsLibraryHidden}/>
        </section>}

        {activeSection==='tools'&&<section id="settings-panel-tools" className="settings-card settings-section compact-card" aria-labelledby="settings-title-tools">
          <div className="settings-card-head"><div><h2 id="settings-title-tools" tabIndex={-1}>{t("Advanced")}</h2><p>{t("Tools used for thumbnails and video compatibility.")}</p></div></div>
          <dl className="tool-status admin-setting-group" aria-label={t("Media tools")} aria-live="polite">
            {(['ffmpeg','ffprobe'] as const).map(tool=>{
              const available=health.data?.[tool];
              return <div key={tool}><dt>{tool==='ffmpeg'?t("FFmpeg"):'ffprobe'}</dt><dd>
                {available!==undefined&&(available?<CheckCircle aria-hidden="true"/>:<WarningCircle aria-hidden="true"/>)}
                {available===undefined?(health.isError?t("Could not check"):t("Checking…")):available?t("Available"):t("Not found")}
              </dd></div>;
            })}
          </dl>
        </section>}
      </div>
    </div>
  </div>;
}

function LiveTvSettings(){
  useLocale();
  const client=useQueryClient(),[dnsDraft,setDnsDraft]=useState<boolean|null>(null);
  const settings=useQuery({queryKey:['iptv-origins'],queryFn:api.liveTv.origins});
  const save=useMutation({mutationFn:api.liveTv.saveOrigins,onSuccess:result=>{
    client.setQueryData(['iptv-origins'],result);
    setDnsDraft(null);
    void client.invalidateQueries({queryKey:['iptv-channels']});
  }});
  return <section id="settings-panel-live-tv" className="settings-card settings-section" aria-labelledby="settings-title-live-tv">
    <div className="settings-card-head"><div><h2 id="settings-title-live-tv" tabIndex={-1}>{t("Live TV")}</h2><p>{t("Choose which public sources this server can relay.")}</p></div></div>
    {settings.isPending&&<p role="status">{t("Loading…")}</p>}
    {settings.isError&&<div className="error-copy" role="alert"><p>{t(settings.error.message)}</p><Button variant="secondary" onPress={()=>void settings.refetch()}>{t("Try again")}</Button></div>}
    {settings.data&&<form className="live-tv-policy" onSubmit={event=>{
      event.preventDefault();
      const value=new FormData(event.currentTarget).get('origins');
      if(typeof value==='string'&&!save.isPending)save.mutate({origins:value.split(/\r?\n/).map(origin=>origin.trim()).filter(Boolean),dnsFallback:dnsDraft??settings.data.dnsFallback});
    }}>
      <label htmlFor="live-tv-policy-origins">{t("Allowed Live TV sources")}</label>
      <p id="live-tv-policy-help">{t("Enter one HTTPS origin per line. Include any separate origins that serve playlists or video segments.")}</p>
      <TextArea key={settings.data.origins.join('\n')} id="live-tv-policy-origins" name="origins" aria-describedby="live-tv-policy-help"
        rows={4} maxLength={16384} defaultValue={settings.data.origins.join('\n')} spellCheck={false} disabled={save.isPending} onChange={()=>save.reset()}/>
      <SettingSwitch title={t("Retry with DNS records for approved sources")} description={t("Use your configured DNS servers if the system returns only non-public addresses. Only public addresses are accepted.")}
        checked={dnsDraft??settings.data.dnsFallback} disabled={save.isPending} onChange={value=>{setDnsDraft(value);save.reset();}}/>
      <div className="settings-section-actions">
        <Button type="submit" variant="secondary" isPending={save.isPending}>{t("Save settings")}</Button>
        {save.isSuccess&&<span className="settings-saved" role="status"><CheckCircle/> {t("Saved")}</span>}
        {save.error&&<p className="error-copy" role="alert">{t(save.error.message)}</p>}
      </div>
    </form>}
  </section>;
}

function SettingSwitch({checked,onChange,title,description,disabled=false}:{checked:boolean;onChange:(value:boolean)=>void;title:string;description:string;disabled?:boolean}){
  return <div className="setting-row"><div className="setting-copy"><div><strong>{title}</strong><p>{description}</p></div></div><Switch isSelected={checked} isDisabled={disabled} onChange={onChange} aria-label={title}><Switch.Content><Switch.Control><Switch.Thumb/></Switch.Control></Switch.Content></Switch></div>;
}
