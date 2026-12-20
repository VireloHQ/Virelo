import { viewer } from '../local-library';
import { OnlineSessions } from '@virelo/web-ui/components/OnlineSessions.tsx';
import { signOutViewer, unshareLibrary, useInvitation, useOnlineSessions } from '../hosting/host';
import { libraryKey } from '../hosting/accounts';
import { Trans } from '@virelo/web-ui/i18n/Trans.tsx';
import { t, useLocale } from '../i18n';
import { PageSkeleton } from '@virelo/web-ui/components/PageSkeleton.tsx';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { Avatar } from '@virelo/web-ui/components/Avatar.tsx';
import { useHostingSettings } from '../hosting/HostAccess';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Switch } from '@heroui/react';
import { ArrowLeft, ArrowsClockwise, CheckCircle, FolderPlus, HardDrives, ImageSquare, ShieldCheck, WarningCircle } from '@phosphor-icons/react';
import { api } from '../api';
import { ScanProgress } from '@virelo/web-ui/components/ScanProgress.tsx';
import { Select } from '@virelo/web-ui/components/Select.tsx';
import { SettingsNavigation, settingsItems } from '@virelo/web-ui/components/SettingsNavigation.tsx';
import { ShortsLibrarySettings } from '@virelo/web-ui/components/ShortsLibrarySettings.tsx';
import { AboutSettings } from '@virelo/web-ui/components/AboutSettings.tsx';
import { LibraryContentsSetting } from '@virelo/web-ui/components/LibraryContentsSetting.tsx';
import { ConfirmationDialog } from '@virelo/web-ui/components/ConfirmationDialog.tsx';
import { QueueLayoutSetting } from '@virelo/web-ui/components/QueueLayoutSetting.tsx';
import { AppearanceSettings } from '../components/AppearanceSettings';
import { AppSettings } from '../components/AppSettings';
import { HomeVisibilitySwitch } from '@virelo/web-ui/components/HomeVisibilitySwitch.tsx';
import { SharingSettings } from '@virelo/web-ui/components/ShareButton.tsx';
import { LibraryGroups, LibrarySettingsItem, LibrarySettingsList, RemoveLibraryButton } from '@virelo/web-ui/components/LibrarySettingsItem.tsx';
import { LibraryMetadataSwitch } from '../components/LibraryMetadataSwitch';
import { VolumeLevelingSetting } from '@virelo/web-ui/components/VolumeLevelingSetting.tsx';
import { PreviewSetting } from '@virelo/web-ui/components/PreviewSetting.tsx';
import { accountSection } from '@virelo/web-ui/components/AccountManager.tsx';
import { HostCodeSettings, HostSignIn, HostingSettings, LibrarySharingSwitch } from '../hosting/HostingSettings';
import { ViewerSharingPolicy } from '../hosting/HostingPolicy';
import { HostingAccounts, SavedLogins } from '../hosting/HostingAccounts';
import type { Library, QueueBehavior } from '../types';
import { BrowserBackupSettings } from '../components/BrowserBackup';
import { AppWindow, Database } from '@phosphor-icons/react';

const metadataSection = {id:'metadata',label:'Metadata',description:'Titles and artwork',icon:ImageSquare} as const;
const localItems = [
  {...settingsItems.libraries, description:'Folders and browser access'},
  metadataSection,
  settingsItems.playback,
  settingsItems.appearance,
  settingsItems.sharing,
  settingsItems.shorts,
  { id:'backup', label:'Export / Import', description:'Settings and library backups', icon:Database },
  { id:'privacy', label:'Privacy', description:'You control access', icon:ShieldCheck },
  { id:'web-app', label:'App', description:'Updates and installation', icon:AppWindow },
  settingsItems.about,
] as const;

const QUEUE_OPTIONS = [
  { value: 'auto', label: 'Auto next, stop at end' },
  { value: 'loop', label: 'Auto next, loop folder' },
  { value: 'manual', label: 'Manual next only' }
];

const settingsSections = localItems.map(({id,label,description,icon})=>({id,label,description,icon}));
const viewerSections = [
  {...settingsItems.account,description:'Shared library'},
  {...settingsItems.libraries,description:'Shared library'},
  settingsItems.playback,settingsItems.appearance,settingsItems.sharing,settingsItems.about
];
const adminViewerSections=[...viewerSections,settingsItems.shorts];
const hostSections = [
  ...localItems.filter(item=>item.id!=='metadata' && item.id!=='shorts').map(item=>({...item,group:'General'})),
  {...accountSection,description:'Manage viewer accounts and library access for WebRTC hosting.'},
  {...settingsItems.activity,description:'Online now'},
  {...metadataSection,group:'Admin'},
  settingsItems.shorts
];
type SettingsSectionId = 'account' | 'activity' | (typeof settingsSections)[number]['id'] | typeof accountSection.id;

export function SettingsView() {
  useLocale();
  const hosting = useHostingSettings();
  const sessions = useOnlineSessions();
  const adminViewer=viewer?.name==='admin' && !!viewer.collection;
  const sections = viewer ? (adminViewer ? adminViewerSections : viewerSections) : hosting.showManager ? hostSections : settingsSections;
  const invitation = useInvitation();
  const client = useQueryClient();
  const settingsQuery = useQuery({ queryKey:['settings'], queryFn:api.settings });
  const libraries = useQuery({ queryKey:['libraries'], queryFn:api.libraries });
  const capabilities = useQuery({ queryKey:['capabilities'], queryFn:api.capabilities });
  const scan = useQuery({ queryKey:['scan'], queryFn:api.scanStatus, refetchInterval:(query)=>query.state.data?.running ? 400 : 2_000 });
  const form = settingsQuery.data;
  const navigate=useNavigate();
  const search=useLocation({select:location=>location.searchStr});
  const requested=new URLSearchParams(search).get('section');
  const selectedSection=sections.find(section=>section.id===requested)?.id;
  const activeSection:SettingsSectionId=selectedSection??(viewer?'account':'libraries');
  const mobileDetail=!!selectedSection;
  const openSection=(id:string)=>{
    void navigate({to:'/app/settings',search:{section:id}});
    if(window.matchMedia('(max-width: 900px)').matches) window.requestAnimationFrame(()=>document.querySelector<HTMLElement>(`#settings-title-${id}`)?.focus());
  };
  const closeSection=()=>{
    void navigate({to:'/app/settings',search:{}});
    window.requestAnimationFrame(()=>document.getElementById(`settings-nav-${activeSection}`)?.focus());
  };

  const invalidateLibrary = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey:['libraries'] }),
      client.invalidateQueries({ queryKey:['home'] }),
      client.invalidateQueries({ queryKey:['media'] }),
      client.invalidateQueries({ queryKey:['thumbnail'] }),
      client.invalidateQueries({ queryKey:['folders'] }),
      client.invalidateQueries({ queryKey:['shorts'] }),
      client.invalidateQueries({ queryKey:['scan'] })
    ]);
  };
  const save = useMutation({ scope:{id:'settings'}, mutationFn:api.saveSettings, onSuccess:(data)=>{ client.setQueryData(['settings'], data); void client.invalidateQueries({ queryKey:['shorts'] }); } });
  const add = useMutation({ mutationFn:api.addLibrary, onSuccess:invalidateLibrary });
  const reconnect = useMutation({ mutationFn:(id:number)=>api.reconnectLibrary(id), onSuccess:invalidateLibrary });
  const libraryError=[add.error,reconnect.error].find(error=>error&&error.name!=='AbortError');
  const remove = useMutation({ mutationFn:(id:number)=>api.removeLibrary(id), onSuccess:invalidateLibrary });
  const clearMetadata = useMutation({mutationFn:api.clearAllMetadata});

  const libraryList = (items:Library[]) => <LibrarySettingsList sharingLabel={hosting.showManager?t("Sharing"):undefined}>
    {items.map((library) => <LibrarySettingsItem key={library.id} label={library.label}
      details={<div className="library-connection-info">
        {library.connected ? <span className="library-connected"><CheckCircle aria-hidden="true"/>{t("Connected")}</span>
          : <Button size="sm" variant="ghost" className="library-reconnect" aria-label={t("Reconnect {value0}",{value0:library.label})}
            isPending={reconnect.isPending&&reconnect.variables===library.id} isDisabled={reconnect.isPending}
            onPress={()=>reconnect.mutate(library.id)}><ArrowsClockwise aria-hidden="true"/>{t("Reconnect")}</Button>}
        {!hosting.showManager && !library.persistent && <span>{t("Temporary")}</span>}
      </div>}
      actions={<RemoveLibraryButton label={library.label} onRemove={()=>{
        unshareLibrary(libraryKey(library));
        return remove.mutateAsync(library.id);
      }}
        note={t("Watch progress and favorites for this folder will be cleared in this browser.")}/>}>
      <HomeVisibilitySwitch library={library} save={api.setHomeLibraryHidden}/>
      <LibraryMetadataSwitch library={library}/>
      {hosting.showManager && <LibrarySharingSwitch library={library} settings={hosting}/>}
    </LibrarySettingsItem>)}
  </LibrarySettingsList>;

  if (!form) return <PageSkeleton kind="settings" />;
  const startScan = async () => {
    await api.startScan();
    await client.invalidateQueries({ queryKey:['scan'] });
    window.setTimeout(() => { void invalidateLibrary(); }, 500);
  };

  return <div className={`content-view settings-view${mobileDetail?' settings-detail-open':''}`}>
    <header className="settings-heading"><h1>{t("Settings")}</h1></header>
    {save.error && <div className="settings-save-error"><p className="error-copy" role="alert">{t(save.error.message)}</p><Button variant="secondary" onPress={()=>save.mutate(save.variables!)}>{t("Try again")}</Button></div>}

    <div className="settings-layout">
      <SettingsNavigation sections={sections} activeSection={activeSection} detailOpen={mobileDetail} onSelect={openSection}/>

      <div className="settings-content">
        <button type="button" className="settings-back" onClick={closeSection}><ArrowLeft aria-hidden="true"/> {t("All settings")}</button>
        {activeSection==='account' && viewer && <section id="settings-panel-account" className="settings-card settings-section account-profile">
          <div className="account-profile-header"><div className="profile-identity"><Avatar value={viewer.avatar} name={viewer.name} size={52}/><div><h2 id="settings-title-account" tabIndex={-1}>{viewer.displayName||viewer.name}</h2><p>{t("User")} · @{viewer.name}</p></div></div>
            <Button variant="secondary" onPress={viewer.logout}>{t("Sign out")}</Button></div>
        </section>}
        {activeSection==='appearance'&&<AppearanceSettings/>}
        {activeSection === 'sharing' && (viewer ? <>
          <SharingSettings webOnly invitation={invitation}/>
          <ViewerSharingPolicy room={viewer.room}/>
        </> :
          <HostingSettings libraries={libraries.data ?? []} settings={hosting} onManage={()=>openSection('accounts')}
            onActivity={()=>openSection('activity')} onLibraries={()=>openSection('libraries')}/>)}
        {activeSection==='activity' && <section id="settings-panel-activity" className="settings-card settings-section" aria-labelledby="settings-title-activity">
          <div className="settings-card-head"><div><h2 id="settings-title-activity" tabIndex={-1}>{t("Activity")}</h2>
            <p>{t("Tabs sharing a login appear together. Separate logins appear on separate rows.")}</p></div>
            <Button variant="secondary" onPress={()=>openSection('sharing')}>{t("Sharing")}</Button>
          </div>
          {hosting.unlocked ? <>
            <HostCodeSettings settings={hosting}/>
            <OnlineSessions sessions={sessions} onSignOut={signOutViewer}/>
            <SavedLogins accounts={hosting.accounts}/>
          </> : <HostSignIn settings={hosting}/>}
        </section>}
        {activeSection === 'accounts' && <HostingAccounts libraries={libraries.data ?? []} settings={hosting} onSharing={()=>openSection('sharing')}/>}
        {activeSection === 'backup' && <BrowserBackupSettings/>}
        {activeSection === 'web-app' && <AppSettings/>}
        {activeSection === 'about' && <AboutSettings/>}
        {activeSection === 'libraries' && viewer && <section id="settings-panel-libraries" className="settings-card settings-section" aria-labelledby="settings-title-libraries">
          <div className="settings-card-head"><div><h2 id="settings-title-libraries" tabIndex={-1}>{t("Libraries")}</h2></div></div>
          <LibraryContentsSetting/>
          {libraries.data?.length ? <LibrarySettingsList metadata={false} canRemove={false}>
            {libraries.data.map(lib=><LibrarySettingsItem key={lib.id} label={lib.label}>
              <HomeVisibilitySwitch library={lib} save={api.setHomeLibraryHidden}/>
            </LibrarySettingsItem>)}
          </LibrarySettingsList> : <p>{t("No folders selected.")}</p>}
        </section>}
        {activeSection === 'libraries' && !viewer && <section id="settings-panel-libraries" className="settings-card settings-section" aria-labelledby="settings-title-libraries">
          <div className="settings-card-head">
            <div><h2 id="settings-title-libraries" tabIndex={-1}>{t("Libraries")}</h2><p>{t("Choose folders that Virelo can read in this browser.")}</p></div>
            <Button isPending={add.isPending} onPress={()=>add.mutate()}><FolderPlus/> {t("Add folder")}</Button>
          </div>
          {!capabilities.data?.secureContext && <p className="browser-warning"><WarningCircle/> {t("Folder access requires HTTPS or localhost.")}</p>}
          <LibraryContentsSetting/>
          {capabilities.data && !capabilities.data.directoryPicker && <p className="browser-warning"><WarningCircle/> {t("This browser can use selected files for the current session, but may ask for the folder again after a reload.")}</p>}
          {libraryError&&<p className="error-copy" role="alert">{t(libraryError.message)}</p>}
          {hosting.showManager && <div className="setting-row settings-action-row">
            <div className="setting-copy"><strong>{t("Libraries to host")}</strong>
              <p id="library-sharing-help">{t("Viewers can only see libraries selected here and allowed in Account Manager.")}</p>
              {hosting.active && <p>{t("Changes apply immediately while hosting.")}</p>}
            </div>
            <Button variant="secondary" onPress={()=>openSection('sharing')}>{t("Sharing")}</Button>
          </div>}
          {hosting.showManager && !hosting.unlocked && <div className="setting-row library-host-unlock">
            <span>{t("Sign in to manage sharing")}</span>
            <HostSignIn settings={hosting}/>
          </div>}
          {libraries.data?.length ? (hosting.showManager
            ? <LibraryGroups libraries={libraries.data} renderList={libraryList}/>
            : libraryList(libraries.data)) : libraries.data?.length === 0 ? <p className="settings-empty-copy">{t("No folders selected.")}</p> : null}
          {!!libraries.data?.length&&<p id="library-metadata-help" className="settings-library-note">{t("Online metadata is off by default. Turn it on only for libraries you want to match. Turning it off removes those matches.")}</p>}

          <section className="library-scan-settings" aria-labelledby="library-scan-title">
            <h3 id="library-scan-title">{t("Scan")}</h3>
            <SettingSwitch checked={save.isPending&&save.variables.audioAnalysisEnabled!==undefined?save.variables.audioAnalysisEnabled:form.audioAnalysisEnabled} disabled={save.isPending} onChange={(value)=>save.mutate({audioAnalysisEnabled:value})} title={t("Analyze audio during scans")} description={t("Measure loudness for more consistent playback. Scans take longer.")}/>
            <div className="scan-strip">
              {scan.data?.running ? <ScanProgress status={scan.data} compact/> : <div><CheckCircle/><span><strong>{t(scan.data?.message || 'Ready')}</strong></span></div>}
              <Button variant="secondary" isDisabled={save.isPending || scan.data?.running || !libraries.data?.length} onPress={()=>void startScan()}><ArrowsClockwise/> {t("Scan now")}</Button>
            </div>
          </section>
        </section>}

        {activeSection === 'metadata' && <section id="settings-panel-metadata" className="settings-card settings-section" aria-labelledby="settings-title-metadata">
          <div className="settings-card-head"><div><h2 id="settings-title-metadata" tabIndex={-1}>{t("Metadata")}</h2><p>{t("Manage titles and artwork stored in this browser.")}</p></div></div>
          <div className="setting-row settings-action-row"><div className="setting-copy"><div><strong>{t("Clear all metadata")}</strong><p>{t("Reset titles and remove matched descriptions and artwork from every added library. Videos, generated thumbnails, favorites and watch progress stay intact.")}</p></div></div><ConfirmationDialog triggerLabel={t("Clear all metadata")} title={t("Clear all metadata?")} confirmLabel={t("Clear metadata")} onConfirm={()=>clearMetadata.mutateAsync()}><p><Trans message="Clear matched titles, descriptions and artwork from {value0}. Titles will return to filenames." values={{value0:<strong>{t("every added library")}</strong>}}/></p><p>{t("Libraries with online metadata enabled can match these videos again on a later scan.")}</p><p>{t("Your videos, generated thumbnails, favorites and watch progress will stay intact.")}</p></ConfirmationDialog></div>
          <div role="status">{clearMetadata.isSuccess&&<p><Trans message="Metadata cleared for {value0} videos." values={{value0:clearMetadata.data.cleared}}/></p>}</div>
        </section>}

        {activeSection === 'playback' && <section id="settings-panel-playback" className="settings-card settings-section" aria-labelledby="settings-title-playback">
          <div className="settings-card-head"><div><h2 id="settings-title-playback" tabIndex={-1}>{t("Playback")}</h2><p>{t("Choose what happens when a video ends in a folder queue.")}</p></div></div>
          <QueueLayoutSetting/>
          <VolumeLevelingSetting/>
          <PreviewSetting/>
          {(!viewer || adminViewer) && <>
          <div className="setting-row"><div className="setting-copy"><div><strong>{t("Queue advance")}</strong><p>{t("Auto-advance, loop, or manually step through the folder.")}</p></div></div>
            <Select className="settings-picker" label={t("Queue advance")} value={save.isPending&&save.variables.queueBehavior?save.variables.queueBehavior:form.queueBehavior} options={QUEUE_OPTIONS.map(option=>({...option,label:t(option.label)}))} align="end" onChange={(value)=>save.mutate({queueBehavior:value as QueueBehavior})}/></div>
          <SettingSwitch checked={save.isPending&&save.variables.queueResumePosition!==undefined?save.variables.queueResumePosition:form.queueResumePosition} onChange={value=>save.mutate({queueResumePosition:value})} title={t("Resume watched positions during autoplay")} description={t("When the queue advances automatically, resume each video's saved position. Turn off to start from the beginning.")}/>
          </>}
        </section>}

        {activeSection === 'shorts' && <section id="settings-panel-shorts" className="settings-card settings-section" aria-labelledby="settings-title-shorts">
          <div className="settings-card-head"><div><h2 id="settings-title-shorts" tabIndex={-1}>{t("Shorts")}</h2><p>{t("Choose which local videos appear in the vertical feed.")}</p></div></div>
          <SettingSwitch checked={save.isPending&&save.variables.shortsIncludeLandscapes!==undefined?save.variables.shortsIncludeLandscapes:form.shortsIncludeLandscapes} onChange={(value)=>save.mutate({shortsIncludeLandscapes:value})} title={t("Include landscape videos")} description={t("Fit landscape videos by width in the Shorts player.")}/>
          <SettingSwitch checked={save.isPending?(save.variables.shortsResumePosition??form.shortsResumePosition):form.shortsResumePosition} onChange={value=>save.mutate({shortsResumePosition:value})} title={t("Resume videos in Shorts")} description={t("Continue from the saved position instead of starting from the beginning.")}/>
          <ShortsLibrarySettings load={api.libraries} save={api.setShortsLibraryHidden}/>
        </section>}

        {activeSection === 'privacy' && <section id="settings-panel-privacy" className="settings-card settings-section compact-card" aria-labelledby="settings-title-privacy">
          <div className="settings-card-head"><div><h2 id="settings-title-privacy" tabIndex={-1}>{t("Privacy")}</h2><p>{t("You control access")}</p></div></div>
          <div className="privacy-facts">
            <div><ShieldCheck/><span><strong>{t("No file uploads")}</strong><small>{t("Only WebRTC hosting sends video directly to signed-in viewers.")}</small></span></div>
            <div><HardDrives/><span><strong>{t("Browser storage")}</strong><small>{t("Saved in this browser.")}</small></span></div>
            <div><WarningCircle/><span><strong>{t("You control access")}</strong><small>{t("Remove a library at any time or revoke site permissions in your browser.")}</small></span></div>
            <div><ShieldCheck/><span><strong>{t("Online metadata")}</strong><small>{t("Virelo contacts TMDB only for libraries you enable in Settings.")}</small></span></div>
          </div>
          <div className="settings-tmdb-credit">
            <strong>{t("Credits")}</strong>
            <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer"><img src="/brands/tmdb.svg" alt={t("TMDB logo")}/></a>
            <small lang="en">{TMDB_ATTRIBUTION}</small>
          </div>
        </section>}
      </div>
    </div>
  </div>;
}

const TMDB_ATTRIBUTION='This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.';

function SettingSwitch({ checked, onChange, title, description, disabled=false }: { checked:boolean; onChange:(value:boolean)=>void; title:string; description:string; disabled?:boolean }) {
  return <div className="setting-row"><div className="setting-copy"><div><strong>{title}</strong><p>{description}</p></div></div><Switch isSelected={checked} isDisabled={disabled} onChange={onChange} aria-label={title}><Switch.Content><Switch.Control><Switch.Thumb/></Switch.Control></Switch.Content></Switch></div>;
}
