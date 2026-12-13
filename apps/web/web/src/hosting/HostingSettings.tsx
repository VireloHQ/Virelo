import { useEffect, useState, type FormEvent } from 'react';
import { Button, Input, Switch } from '@heroui/react';
import { Broadcast, Folders, Stop, UsersThree } from '@phosphor-icons/react';
import { ConfirmationDialog } from '@virelo/web-ui/components/ConfirmationDialog.tsx';
import { SharingSettings } from '@virelo/web-ui/components/ShareButton.tsx';
import { LibrarySettingMessage, LibrarySettingSwitch } from '@virelo/web-ui/components/LibrarySettingsItem.tsx';
import { useMutation } from '@tanstack/react-query';
import { t, useLocale } from '../i18n';
import type { Library } from '../types';
import { accountKey, createAccount, derive, disabledKey, libraryKey, type Account } from './accounts';
import { resetHosting } from './publication';
import { publish, resetSelection, setLibraryShared, stopHosting, updateHostAccounts, useHost, useInvitation, useOnlineSessions, useSharedLibraries } from './host';
import './hosting.css';

function readAccounts():Account[] {
  try {
    const users = JSON.parse(localStorage.getItem(accountKey) || '[]');
    return Array.isArray(users) && users[0]?.name === 'admin' ? users : [];
  } catch { return []; }
}

// Re-authenticate on a new visit. The live library list belongs to the tab.
export function useHostingSettings() {
  const host = useHost();
  const [accounts,setAccounts] = useState(readAccounts);
  const [enabled,setEnabled] = useState(()=>!!accounts.length && !localStorage.getItem(disabledKey));
  const [unlocked,setUnlocked] = useState(false);
  const selection=useSharedLibraries();
  const active = host.status === 'live' || host.status === 'reconnecting' || host.status === 'starting';

  useEffect(()=>{
    function changed(event:StorageEvent) {
      if (event.key && event.key !== accountKey && event.key !== disabledKey) return;
      const next = readAccounts();
      setUnlocked(false);
      if (!next.length || localStorage.getItem(disabledKey)) resetSelection();
      setAccounts(next);
      setEnabled(!!next.length && !localStorage.getItem(disabledKey));
    }
    window.addEventListener('storage',changed);
    return ()=>window.removeEventListener('storage',changed);
  },[]);

  function enable(on:boolean) {
    try {
      if (on) localStorage.removeItem(disabledKey);
      else localStorage.setItem(disabledKey,'1');
    } catch { /* Storage errors surface when saving an account. */ }
    setEnabled(on);
    setUnlocked(false);
    resetSelection();
  }
  function save(next:Account[]) {
    if ((active && !next.length) || localStorage.getItem(disabledKey) || JSON.stringify(readAccounts()) !== JSON.stringify(accounts)) throw new Error('This account changed elsewhere. Reload the user before saving.');
    if (next.length) localStorage.setItem(accountKey,JSON.stringify(next));
    else { resetHosting(localStorage); localStorage.removeItem(accountKey); }
    updateHostAccounts(next);
    setAccounts(next);
    if (!next.length) enable(false);
  }
  return {host,active,accounts,enabled,enable,unlocked,setUnlocked,selection,save,
    showManager:enabled && accounts.length>0};
}

export type HostingState = ReturnType<typeof useHostingSettings>;

export function HostSignIn({settings}:{settings:HostingState}) {
  const {accounts,active,save,setUnlocked} = settings;
  const [error,setError] = useState('');
  const [saving,setSaving] = useState(false);
  const creating = !accounts.length;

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
      if (creating) {
        const admin = await createAccount('admin',password,[]);
        if (!form.isConnected) return;
        save([admin]);
      }
      else {
        const key = await derive(password,accounts[0].salt);
        if (!form.isConnected) return;
        if (key !== accounts[0].verifier || key !== readAccounts()[0]?.verifier) return setError('Username or password is incorrect.');
      }
      setUnlocked(true);
    } catch { setError('Could not update this account.'); }
    finally { setSaving(false); }
  }
  return <form className="account-form host-sign-in" onSubmit={submit}>
    <strong>{creating?t("Create administrator"):t("Administrator")}</strong>
    <label htmlFor="host-username">{t("Username")}</label>
    <Input id="host-username" name="username" autoComplete="username" value="admin" readOnly/>
    <label htmlFor="host-password">{t("Password")}</label>
    <Input id="host-password" name="password" type="password" autoComplete={creating?'new-password':'current-password'} required maxLength={256}/>
    {creating && <><small>{t("Use at least 12 characters.")}</small>
      <label htmlFor="host-confirm">{t("Confirm password")}</label>
      <Input id="host-confirm" name="confirm" type="password" autoComplete="new-password" required maxLength={256}/></>}
    {error && <p className="error-copy" role="alert">{t(error)}</p>}
    <div className="account-editor-actions">
      <Button type="submit" isPending={saving}>{creating?t("Create administrator"):t("Sign in")}</Button>
      {!active && !creating && !saving && <ResetAccounts settings={settings}/>}
    </div>
  </form>;
}

export function ResetAccounts({settings}:{settings:HostingState}) {
  return <ConfirmationDialog triggerVariant="ghost" triggerLabel={t("Reset hosting accounts")}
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
  const {host,active,enabled,unlocked,accounts,selection} = settings;
  const invitation = useInvitation();
  const sessions = useOnlineSessions();
  const available = isSecureContext && !!globalThis.RTCPeerConnection;
  const selected = libraries.filter(lib=>lib.connected && selection.includes(libraryKey(lib)));
  return <>
    <SharingSettings webOnly invitation={invitation}/>
    <section className="settings-section peer-host">
      <div className="setting-row">
        <div className="setting-copy"><strong>{t("Host your library")}</strong>
          <p>{active ? t("Keep this tab open. Stopping disconnects viewers. The same link works when you restart.") :
            t("Set up WebRTC hosting for other devices. Nothing is shared until you start hosting.")}</p></div>
        <Switch aria-label={t("Host your library")} isSelected={enabled || active} isDisabled={active || !available}
          onChange={settings.enable}>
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
          </div>
          <Button variant="secondary" onPress={onManage}><UsersThree/>{t("Account Manager")}</Button>
        </div>
      </>}
      {active ? <div className="account-editor-actions">
        <strong role="status">{host.status === 'live'?t("Hosting via WebRTC"):host.status==='reconnecting'?t("Reconnecting to the stream…"):t("Connecting…")}</strong>
        <Button variant="secondary" onPress={onActivity}>{t("Online now")} ({sessions.length})</Button>
        <Button variant="secondary" onPress={stopHosting}><Stop/>{t("Stop hosting")}</Button>
      </div> : enabled && available && (unlocked ? <>
        <p className="account-notice">{t("Share only with trusted people. Peers can see each other’s IP address. Viewers can save videos.")}</p>
        {host.status === 'empty' && <p className="error-copy" role="alert">{t("No videos found")}</p>}
        {host.status === 'failed' && <p className="error-copy" role="alert">{t("Cannot reach your server")}</p>}
        <div className="account-editor-actions">
          <Button isDisabled={!selected.length} onPress={()=>void publish(accounts,selected)}><Broadcast/>{t("Start hosting")}</Button>
        </div>
      </> : <HostSignIn settings={settings}/>)}
    </section>
  </>;
}
