import { useEffect, useState, type FormEvent } from 'react';
import { Button, Switch } from '@heroui/react';
import { Broadcast, Stop, UserPlus } from '@phosphor-icons/react';
import { ConfirmationDialog } from '@virelo/web-ui/components/ConfirmationDialog.tsx';
import { SharingSettings } from '@virelo/web-ui/components/ShareButton.tsx';
import { t, useLocale } from '../i18n';
import type { Library } from '../types';
import { accountKey, createAccount, derive, disabledKey, libraryKey, type Account } from './accounts';
import { publish, stopHosting, useHost, useInvitation } from './host';
import './hosting.css';

function readAccounts():Account[] {
  try {
    const users = JSON.parse(localStorage.getItem(accountKey) || '[]');
    return Array.isArray(users) && users[0]?.name === 'admin' ? users : [];
  } catch { return []; }
}

function LibraryChoices({libraries,selected,change}:{libraries:Library[];selected:string[];change:(keys:string[])=>void}) {
  return <fieldset className="peer-choices">
    <legend>{t("Library access")}</legend>
    {!libraries.length && <p>{t("No folders selected.")}</p>}
    {libraries.map(lib=>{
      const key = libraryKey(lib);
      return <label key={key}>
        <input type="checkbox" disabled={!lib.connected} checked={lib.connected && selected.includes(key)}
          onChange={event=>change(event.target.checked ? [...selected,key] : selected.filter(id=>id!==key))}/>
        {lib.label}{!lib.connected && <small>{t("Folder access needs to be restored.")}</small>}
      </label>;
    })}
  </fieldset>;
}

export function HostingSettings({libraries}:{libraries:Library[]}) {
  useLocale();
  const host = useHost();
  const invitation = useInvitation();
  const [accounts,setAccounts] = useState(readAccounts);
  const [enabled,setEnabled] = useState(()=>!!accounts.length && !localStorage.getItem(disabledKey));
  const [unlocked,setUnlocked] = useState(false);
  const [adding,setAdding] = useState(false);
  const [grants,setGrants] = useState<string[]>([]);
  const [selection,setSelection] = useState<string[]>([]);
  const [error,setError] = useState('');
  const [saving,setSaving] = useState(false);
  const active = host.status === 'live' || host.status === 'starting';
  const creating = !accounts.length || adding;
  const available = isSecureContext && !!globalThis.RTCPeerConnection;
  const selected = libraries.filter(lib=>lib.connected && selection.includes(libraryKey(lib)));

  useEffect(()=>{
    function changed(event:StorageEvent) {
      if (event.key && event.key !== accountKey && event.key !== disabledKey) return;
      const next = readAccounts();
      setUnlocked(false); setAdding(false); setAccounts(next); setEnabled(!!next.length && !localStorage.getItem(disabledKey));
    }
    window.addEventListener('storage',changed);
    return ()=>window.removeEventListener('storage',changed);
  },[]);

  function save(next:Account[]) {
    if (JSON.stringify(readAccounts()) !== JSON.stringify(accounts)) throw new Error('This account changed elsewhere. Reload the user before saving.');
    if (next.length) localStorage.setItem(accountKey,JSON.stringify(next));
    else localStorage.removeItem(accountKey);
    setAccounts(next);
  }

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const name = adding ? String(data.get('username')).trim() : 'admin';
    const password = String(data.get('password'));
    setError('');
    if (!name) return setError('Enter a username.');
    if (adding && accounts.some(user=>user.name.toLowerCase()===name.toLowerCase())) return setError('This username is already in use.');
    if (creating && password.trim().length < 12) return setError('Use at least 12 characters.');
    if (creating && data.get('confirm') !== password) return setError('The passwords do not match.');
    setSaving(true);
    try {
      if (creating) save([...accounts,await createAccount(name,password,adding?grants:[])]);
      else if (await derive(password,accounts[0].salt) !== accounts[0].verifier) return setError('Username or password is incorrect.');
      setUnlocked(true); setAdding(false); setGrants([]);
    } catch { setError('Could not update this account.'); }
    finally { setSaving(false); }
  }

  return <>
    <SharingSettings webOnly invitation={invitation}/>
    <section className="settings-section peer-host">
      <div className="setting-row">
        <div className="setting-copy"><strong>{t("Host your library")}</strong>
          <p>{active ? t("Keep this tab open. Stopping disconnects viewers and expires the link.") :
            t("Set up WebRTC hosting for other devices. Nothing is shared until you start hosting.")}</p></div>
        <Switch aria-label={t("Host your library")} isSelected={enabled || active} isDisabled={active || saving || !available}
          onChange={on=>{
            try {
              if (on) localStorage.removeItem(disabledKey);
              else localStorage.setItem(disabledKey,'1');
            } catch { /* Storage errors surface when saving an account. */ }
            setEnabled(on);setUnlocked(false);setAdding(false);setError('');
          }}>
          <Switch.Content><Switch.Control><Switch.Thumb/></Switch.Control></Switch.Content>
        </Switch>
      </div>
      {!available && <p>{t("WebRTC requires a supported browser and HTTPS or localhost.")}</p>}
      {active ? <div className="peer-stack">
        <strong role="status">{host.status === 'live'?t("Hosting via WebRTC"):t("Connecting…")}</strong>
        <Button variant="secondary" onPress={stopHosting}><Stop/>{t("Stop hosting")}</Button>
      </div> : enabled && available && <div className="peer-stack">
        {unlocked && !adding && <>
          <p>{t("Only selected libraries are visible. No selection means no library access.")}</p>
          <LibraryChoices libraries={libraries} selected={selection} change={setSelection}/>
          <p>{t("Share only with trusted people. Peers can see each other’s IP address. Viewers can save videos.")}</p>
          <p>{t("Keep this tab open. Stopping disconnects viewers and expires the link.")}</p>
          <Button isDisabled={!selected.length} onPress={()=>void publish(accounts,selected)}><Broadcast/>{t("Start hosting")}</Button>
          {accounts.map(user=><div className="peer-user" key={user.name}>
            <div><strong>{user.name}</strong><p>{user.name === 'admin' ? t("Administrator") :
              libraries.filter(lib=>user.libraries.includes(libraryKey(lib))).map(lib=>lib.label).join(', ') || t("No folders selected.")}</p></div>
            {user.name !== 'admin' && <ConfirmationDialog triggerLabel={t("Delete user")} title={t("Delete {value0}?",{value0:user.name})}
              confirmLabel={t("Delete user")} onConfirm={async()=>save(accounts.filter(account=>account!==user))}>
              <p>{t("Original video files are never deleted.")}</p>
            </ConfirmationDialog>}
          </div>)}
          <Button variant="secondary" onPress={()=>{setAdding(true);setGrants([]);setError('');}}><UserPlus/>{t("Add user")}</Button>
        </>}
        {(!unlocked || adding) && <form className="peer-stack" onSubmit={submit}>
          <strong>{adding?t("Add user"):creating?t("Create administrator"):t("Administrator")}</strong>
          <label>{t("Username")}<input name="username" autoComplete="username" defaultValue={adding?'':'admin'} readOnly={!adding} required maxLength={48}/></label>
          <label>{t("Password")}<input name="password" type="password" autoComplete={creating?'new-password':'current-password'} required maxLength={256}/></label>
          {creating && <><small>{t("Use at least 12 characters.")}</small>
            <label>{t("Confirm password")}<input name="confirm" type="password" autoComplete="new-password" required maxLength={256}/></label></>}
          {adding && <LibraryChoices libraries={libraries} selected={grants} change={setGrants}/>}
          <div className="peer-actions">
            <Button type="submit" isPending={saving} isDisabled={adding && !grants.length}>{adding?t("Create user"):creating?t("Create administrator"):t("Sign in")}</Button>
            {adding && <Button variant="ghost" isDisabled={saving} onPress={()=>{setAdding(false);setError('');}}>{t("Cancel")}</Button>}
          </div>
        </form>}
        {error && <p role="alert">{t(error)}</p>}
        {host.status === 'failed' && <p role="alert">{t("Could not host. Check the connection and select a library with videos.")}</p>}
        {!!accounts.length && !adding && !saving && <ConfirmationDialog triggerVariant="ghost" triggerLabel={t("Reset hosting accounts")}
          title={t("Reset hosting accounts")} confirmLabel={t("Reset hosting accounts")}
          onConfirm={async()=>{save([]);setUnlocked(false);setEnabled(false);setError('');setSelection([]);}}>
          <p>{t("This removes all hosting accounts from this browser. Your library stays intact.")}</p>
        </ConfirmationDialog>}
      </div>}
    </section>
  </>;
}
