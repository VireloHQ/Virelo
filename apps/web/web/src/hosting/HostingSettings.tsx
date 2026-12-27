import { useEffect, useState, type FormEvent } from 'react';
import { Button, Input, Modal, Switch } from '@heroui/react';
import { ArrowCounterClockwise, Broadcast, CaretRight, Check, Copy, PlugsConnected, Folders, Stop, UsersThree } from '@phosphor-icons/react';
import { savedHosts, type SavedHost } from './device';
import { ConfirmationDialog } from '@virelo/web-ui/components/ConfirmationDialog.tsx';
import { SharingSettings } from '@virelo/web-ui/components/ShareButton.tsx';
import { LibrarySettingMessage, LibrarySettingSwitch } from '@virelo/web-ui/components/LibrarySettingsItem.tsx';
import { useMutation } from '@tanstack/react-query';
import { t, useLocale } from '../i18n';
import type { Library } from '../types';
import { libraryKey } from './accounts';
import { useNavigate } from '@tanstack/react-router';
import { shareLink } from '../utils/share';
import { Avatar } from '@virelo/web-ui/components/Avatar.tsx';
import '@virelo/web-ui/components/AccountForm.css';
import { AvatarPicker } from '@virelo/web-ui/components/AvatarPicker.tsx';
import type { HostingState } from './HostAccess';
import { selectedLibraries, setLibraryShared, stopHosting, useInvitation, useOnlineSessions } from './host';
import { HostingPolicyDialog, type HostingPolicyStep } from './HostingPolicy';
import { acceptedHostingTerms, acceptHostingTerms, saveHostingGuideChoice, skipHostingGuide } from './sharing-policy';
import './hosting.css';

export function HostSignIn({settings}:{settings:HostingState}) {
  return <Button variant="secondary" onPress={settings.openLogin}>{t("Sign in")}</Button>;
}

function ConnectToHost({settings}:{settings:HostingState}) {
  const [hosts,setHosts]=useState<SavedHost[]>([]);
  useEffect(()=>{
    let current=true;
    let timer:number|undefined;
    async function refresh() {
      const items=await savedHosts().catch(()=>[]);
      if (!current) return;
      setHosts(items);
      window.clearTimeout(timer);
      const firstExpiry=items.at(-1)?.expires;
      if (firstExpiry) timer=window.setTimeout(refresh,Math.max(1,firstExpiry-Date.now()));
    }
    void refresh();
    window.addEventListener('storage',refresh);
    return ()=>{
      current=false;
      window.clearTimeout(timer);
      window.removeEventListener('storage',refresh);
    };
  },[]);
  const [error,setError]=useState('');
  const [pendingUrl,setPendingUrl]=useState('');
  const ownInvitation=useInvitation();
  const title=t("Connect to host");
  function connect(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value=String(new FormData(event.currentTarget).get('host')).trim();
    let invitation=value.replace(/[\s-]/g,'').toLowerCase();
    if (value.includes('#')) {
      try {
        const link=new URL(value);
        invitation=link.origin===location.origin && link.hash.startsWith('#share=') ? link.hash.slice(7) : '';
      } catch { invitation=''; }
    }
    if (!/^[a-f0-9]{32}(?:\/[1-9]\d*)?$/.test(invitation)) {
      setError('Enter a valid host code or a share link from this site.');
      return;
    }
    openInvitation(invitation);
  }
  function openInvitation(invitation:string) {
    const url=shareLink(location.origin,'/',true)+'#share='+invitation;
    if (ownInvitation && (url===ownInvitation || url.startsWith(ownInvitation+'/'))) {
      setError('This tab is already hosting that library.');
      return;
    }
    if (settings.active) {
      setPendingUrl(url);
      return;
    }
    location.assign(url);
    settings.dismissLogin();
  }
  return <Modal isOpen onOpenChange={open=>{if (!open) settings.dismissLogin();}}>
    <Modal.Backdrop className="virelo-confirm-backdrop" isDismissable>
      <Modal.Container className="virelo-confirm-container" placement="center" size="sm" scroll="inside">
        <Modal.Dialog className="virelo-confirm-dialog" aria-label={title}>
          <Modal.Header className="virelo-confirm-header"><Modal.Heading className="virelo-confirm-title">{title}</Modal.Heading></Modal.Header>
          <form className="host-sign-in" onSubmit={connect}>
            <Modal.Body className="virelo-confirm-body account-form">
              {hosts.length>0 && <div className="saved-hosts">
                <strong>{t("Saved hosts")}</strong>
                {hosts.map(({room,name})=><Button type="button" key={room} variant="secondary"
                  onPress={()=>openInvitation(room)}>
                  <PlugsConnected aria-hidden="true"/>
                  <span><bdi>{name}</bdi><small dir="ltr">…{room.slice(-8)}</small></span>
                  <CaretRight aria-hidden="true"/>
                </Button>)}
              </div>}
              <label htmlFor="host-code">{t("Host code or share link")}</label>
              <Input id="host-code" name="host" required autoComplete="off" spellCheck={false}
                onChange={()=>setError('')} aria-invalid={!!error}/>
              {error && <p role="alert" className="error-copy">{t(error)}</p>}
            </Modal.Body>
            <div className="host-sign-in-actions">
              <Button type="button" variant="secondary" onPress={settings.dismissLogin}>{t("Cancel")}</Button>
              <Button type="submit">{t("Connect")}</Button>
            </div>
          </form>
          {pendingUrl && <ConfirmationDialog initialOpen="keyboard" triggerLabel={title}
            title={t("Stop hosting and connect?")} confirmLabel={t("Stop hosting and connect")}
            onAfterClose={()=>setPendingUrl('')}
            onConfirm={async()=>{
              stopHosting();
              location.assign(pendingUrl);
              settings.dismissLogin();
            }}>
            <p>{t("Connecting in this tab will stop hosting and disconnect your viewers.")}</p>
          </ConfirmationDialog>}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  </Modal>;
}

export function HostLogin({settings}:{settings:HostingState}) {
  useLocale();
  const navigate=useNavigate();
  const [avatar,setAvatar]=useState<string>();
  const {profile,active} = settings;
  const [error,setError] = useState('');
  const [saving,setSaving] = useState(false);
  const creating = !profile;
  const adminName='admin';
  if (settings.connecting) return <ConnectToHost settings={settings}/>;

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = String(data.get('password'));
    setError('');
    if (creating && password.trim().length < 12) return setError('Use at least 12 characters.');
    if (creating && data.get('confirm') !== password) return setError('The passwords do not match.');
    setSaving(true);
    try {
      await settings.signIn(password,avatar);
      if (creating) void navigate({to:'/app/settings',search:{section:'sharing'}});
    } catch (error) {
      setError(error instanceof DOMException && error.name==='OperationError'
        ? 'Username or password is incorrect.' : 'Could not update this account.');
    }
    finally { setSaving(false); }
  }
  const title=creating?t("Create administrator"):t("Sign in");
  return <Modal isOpen onOpenChange={open=>{if (!open && !saving) settings.dismissLogin();}}>
    <Modal.Backdrop className="virelo-confirm-backdrop" isDismissable={!saving}>
      <Modal.Container className="virelo-confirm-container" placement="center" size="sm" scroll="inside">
        <Modal.Dialog className="virelo-confirm-dialog" aria-label={title}>
          <Modal.Header className="virelo-confirm-header"><Modal.Heading className="virelo-confirm-title">{title}</Modal.Heading></Modal.Header>
          <form className="host-sign-in" onSubmit={submit}>
            <Modal.Body className="virelo-confirm-body account-form">
              {creating ? <>
                <p>{t("Set up WebRTC hosting for other devices. Nothing is shared until you start hosting.")}</p>
                <AvatarPicker name="admin" value={avatar} onChange={setAvatar} disabled={saving}/>
                <label htmlFor="host-username">{t("Username")}</label>
                <Input id="host-username" name="username" autoComplete="username" value="admin" readOnly/>
              </> : <div className="profile-identity">
                <Avatar name="admin" value={profile.avatar} size={52}/>
                <div><strong>{profile.displayName || adminName}</strong><small>{t("Administrator")} · @{adminName}</small></div>
                <input type="hidden" name="username" autoComplete="username" value="admin"/>
              </div>}
              <label htmlFor="host-password">{t("Password")}</label>
              <Input id="host-password" name="password" type="password" autoComplete={creating?'new-password':'current-password'} autoFocus={!creating} required maxLength={256}/>
              {creating && <><small>{t("Use at least 12 characters.")}</small>
                <label htmlFor="host-confirm">{t("Confirm password")}</label>
                <Input id="host-confirm" name="confirm" type="password" autoComplete="new-password" required maxLength={256}/></>}
              {error && <p className="error-copy" role="alert">{t(error)}</p>}
            </Modal.Body>
            <div className="host-sign-in-actions">
              <Button type="submit" isPending={saving}>{creating?t("Create administrator"):t("Sign in")}</Button>
              <Button className="host-auth-cancel" variant="secondary" type="button" isDisabled={saving} onPress={settings.dismissLogin}>{t("Cancel")}</Button>
              <Button className="host-connect" type="button" variant="secondary" isDisabled={saving} onPress={settings.openConnection}>
                <PlugsConnected aria-hidden="true"/>{t("Connect to host")}
              </Button>
              {!active && !creating && !saving && <ResetAccounts settings={settings}/>}
            </div>
          </form>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  </Modal>;
}

function HostCodeValue({code}:{code:string}) {
  const [show,setShow]=useState(false);
  const [feedback,setFeedback]=useState<'copied'|'manual'>();
  useEffect(()=>{
    if (feedback!=='copied') return;
    const timer=window.setTimeout(()=>setFeedback(undefined),2000);
    return ()=>window.clearTimeout(timer);
  },[feedback]);

  async function copyCode(button:HTMLButtonElement) {
    try {
      await navigator.clipboard.writeText(code);
      if (button.isConnected) setFeedback('copied');
    } catch {
      const value=button.querySelector('bdi');
      if (!value || !button.isConnected) return;
      const range=document.createRange();
      range.selectNodeContents(value);
      const selection=window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      setFeedback('manual');
    }
  }

  return <>
    <div className="host-code-value">
      {show ? <button type="button" className="host-code-copy" aria-label={t("Copy host code")}
        onClick={event=>void copyCode(event.currentTarget)}>
        <bdi dir="ltr">{code}</bdi>
        {feedback==='copied'?<Check aria-hidden="true"/>:<Copy aria-hidden="true"/>}
      </button> : <bdi dir="ltr">{'•••• · '+code.slice(-8)}</bdi>}
      <button type="button" className="host-code-toggle" aria-expanded={show}
        onClick={()=>{setFeedback(undefined);setShow(!show);}}>
        {show?t("Hide code"):t("Show code")}
      </button>
    </div>
    <span role="status">{feedback==='copied'?t("Copied"):feedback==='manual'?t("Copy is unavailable here. Select and copy the code above."):null}</span>
  </>;
}

export function HostCodeSettings({settings}:{settings:HostingState}) {
  const invitation=useInvitation();
  const [replaced,setReplaced]=useState(false);
  const code=invitation?.split('#share=')[1];
  if (!settings.unlocked || settings.host.status==='starting' || settings.host.status==='unavailable') return null;
  return <div className="setting-row settings-action-row host-code-settings">
    <div className="setting-copy">
      <strong>{t("Host code")}</strong>
      {code ? <HostCodeValue key={code} code={code}/> : <p role="status">{replaced?t("Code replaced. Start hosting to share the new code."):t("Start hosting to see your code.")}</p>}
    </div>
    <ConfirmationDialog triggerLabel={t("Regenerate code")} triggerVariant="secondary"
      triggerIcon={<ArrowCounterClockwise aria-hidden="true"/>}
      title={t("Replace the host code?")} confirmLabel={t("Regenerate code")}
      onConfirm={async()=>{
        await settings.regenerateCode();
        setReplaced(true);
      }}>
      <p>{t("This stops hosting, invalidates the old links and QR codes, and signs out all viewers. Accounts and library permissions are kept.")}</p>
    </ConfirmationDialog>
  </div>;
}

export function ResetAccounts({settings}:{settings:HostingState}) {
  return <ConfirmationDialog triggerVariant="danger-soft" triggerIcon={<ArrowCounterClockwise aria-hidden="true"/>} triggerLabel={t("Reset hosting accounts")}
    title={t("Reset hosting accounts")} confirmLabel={t("Reset hosting accounts")}
    onConfirm={async()=>settings.save([])}>
    <p>{t("This removes all hosting accounts from this browser. Your library stays intact.")}</p>
  </ConfirmationDialog>;
}

export function LibrarySharingSwitch({library,settings}:{library:Library;settings:HostingState}) {
  const mutation=useMutation({mutationFn:(on:boolean)=>setLibraryShared(library,on)});
  const selected=settings.selection.includes(libraryKey(library));
  return <div>
    <LibrarySettingSwitch label={t("Sharing")} accessibleLabel={t("Share {value0}",{value0:library.label})}
      selected={selected} describedBy="library-sharing-help"
      disabled={!settings.unlocked || settings.host.status==='starting' || mutation.isPending || (!selected && !library.connected)}
      onChange={value=>mutation.mutate(value)}/>
    {mutation.isError && <LibrarySettingMessage error>{t("Could not save this library setting.")}</LibrarySettingMessage>}
  </div>;
}

export function HostingSettings({libraries,settings,onManage,onActivity,onLibraries}:{
  libraries:Library[];settings:HostingState;onManage:()=>void;onActivity:()=>void;onLibraries:()=>void;
}) {
  useLocale();
  const {host,active,enabled,unlocked,selection} = settings;
  const [policy,setPolicy]=useState<HostingPolicyStep|null>(null);
  const invitation = useInvitation();
  const sessions = useOnlineSessions();
  const available = isSecureContext && !!globalThis.RTCPeerConnection;
  const selected = selectedLibraries(libraries,selection);
  const autoHost=useMutation({mutationFn:async (on:boolean)=>settings.setAutoHost(on)});
  function start() {
    setPolicy(null);
    if (!active && enabled && unlocked && selected.length) void settings.start(selected);
  }
  function startWithTerms() {
    if (acceptedHostingTerms()) start();
    else setPolicy('terms');
  }
  const autoToggle=unlocked && available && enabled && (
    <Switch className="host-auto-toggle" aria-label={t("Auto Host")} aria-describedby="auto-host-help"
      isSelected={settings.autoHost} isDisabled={!settings.autoHost && !selected.length} onChange={on=>autoHost.mutate(on)}>
      <span>{t("Auto Host")}</span>
      <Switch.Content><Switch.Control><Switch.Thumb/></Switch.Control></Switch.Content>
    </Switch>
  );
  return <>
    <SharingSettings webOnly invitation={invitation}>
      <Button className="host-connect" variant="secondary" onPress={settings.openConnection}>
        <PlugsConnected aria-hidden="true"/>{t("Connect to host")}
      </Button>
    </SharingSettings>
    <section className="settings-section peer-host">
      <div className="setting-row">
        <div className="setting-copy"><strong>{t("Host your library")}</strong>
          <p>{active ? t("Keep this tab open. Stopping disconnects viewers. The same link works when you restart.") :
            t("Set up WebRTC hosting for other devices. Nothing is shared until you start hosting.")}</p></div>
        <Switch aria-label={t("Host your library")} isSelected={enabled || active} isDisabled={active || !available}
          onChange={on=>on?settings.openLogin():settings.enable(false)}>
          <Switch.Content><Switch.Control><Switch.Thumb/></Switch.Control></Switch.Content>
        </Switch>
      </div>
      {!available && <p>{t("WebRTC requires a supported browser and HTTPS or localhost.")}</p>}
      {enabled && available && (active || unlocked) && <>
        <div className="setting-row settings-action-row">
          <div className="setting-copy"><strong>{t("Libraries to host")}</strong>
            <p>{selected.length ? selected.map(lib=>lib.label).join(' · ') : t("No folders selected.")}</p>
          </div>
          <Button variant="secondary" onPress={onLibraries}><Folders/>{t("Library settings")}</Button>
        </div>
        <div className="setting-row settings-action-row">
          <div className="setting-copy"><strong>{t("Library access")}</strong>
            <p>{t("Manage viewer accounts and library access for WebRTC hosting.")}</p>
            <p>{t("Only devices signed in as admin can view and change your Live TV links, including any access tokens in the URLs.")}</p>
          </div>
          <Button variant="secondary" onPress={onManage}><UsersThree/>{t("Account Manager")}</Button>
        </div>
      </>}
      <HostCodeSettings settings={settings}/>
      {active ? <div className="account-editor-actions">
        <strong role="status">{host.status === 'live'?t("Hosting via WebRTC"):host.status==='reconnecting'?t("Reconnecting to the stream…"):t("Connecting…")}</strong>
        <Button variant="secondary" onPress={onActivity}>{t("Online now")} ({sessions.length})</Button>
        <Button variant="secondary" onPress={stopHosting}><Stop/>{t("Stop hosting")}</Button>
        {autoToggle}
      </div> : enabled && available && (unlocked ? <>
        <p className="account-notice">{t("Viewers see shared subfolder names. This device converts video for lower qualities.")}</p>
        <p className="account-notice">{t("Your IP address may be visible before sign-in. Viewers can save original files, including embedded metadata.")}</p>
        {host.status === 'empty' && <p className="error-copy" role="alert">{t("No videos found")}</p>}
        {host.status === 'failed' && <p className="error-copy" role="alert">{t("Cannot reach your server")}</p>}
        {host.status === 'unavailable' && <p className="error-copy" role="alert">{t("WebRTC hosting is unavailable. You can still watch local files.")}</p>}
        <div className="account-editor-actions">
          <Button isDisabled={!selected.length} onPress={()=>skipHostingGuide()?startWithTerms():setPolicy('guide')}><Broadcast/>{t("Start hosting")}</Button>
          {autoToggle}
        </div>
      </> : <HostSignIn settings={settings}/>)}
      {autoToggle && <p id="auto-host-help" className="account-notice">{t("Start hosting connected shared libraries when you sign in as administrator.")}</p>}
      {autoToggle && autoHost.isError && <LibrarySettingMessage error>{t("Could not save this library setting.")}</LibrarySettingMessage>}
      <div className="viewer-sharing-policy">
        <button type="button" className="hosting-text-link" onClick={()=>setPolicy('options')}>{t("Hosting options")}</button>
        <button type="button" className="hosting-text-link" onClick={()=>setPolicy('read')}>{t("Web sharing terms")}</button>
      </div>
    </section>
    {policy && <HostingPolicyDialog step={policy} onClose={()=>setPolicy(null)}
      onContinue={skip=>{
        saveHostingGuideChoice(skip);
        if (policy==='options') setPolicy(null);
        else startWithTerms();
      }}
      onAccept={()=>{
        acceptHostingTerms();
        start();
      }}/>}
  </>;
}
