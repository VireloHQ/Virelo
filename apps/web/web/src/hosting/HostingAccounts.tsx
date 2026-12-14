import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@heroui/react';
import { Eye } from '@phosphor-icons/react';
import { AccountActions, AccountDisplayName, AccountIdentity, AccountList, AccountManagerPanel, AccountStatus, AccountTabs, accountTabs, AllUsersButton, LibraryAccess } from '@virelo/web-ui/components/AccountManager.tsx';
import { OnlineSessions } from '@virelo/web-ui/components/OnlineSessions.tsx';
import { ConfirmationDialog } from '@virelo/web-ui/components/ConfirmationDialog.tsx';
import { t, useLocale } from '../i18n';
import type { Library } from '../types';
import { allLibraries, createAccount, libraryKey, type Account } from './accounts';
import { savedGrants, sessionsKey } from './publication';
import { lastSessionIp, signOutViewer, useOnlineSessions } from './host';
import { HostSignIn, ResetAccounts } from './HostingSettings';
import type { HostingState } from './HostAccess';

export function SavedLogins({accounts}:{accounts:Account[]}) {
  const locale=useLocale();
  const online=useOnlineSessions();
  const [tick,refresh]=useState(0);
  const records=savedGrants(localStorage,accounts);
  const deadline=records.reduce((earliest,row)=>Math.min(earliest,row.expires),Infinity);
  useEffect(()=>{
    const changed=()=>refresh(value=>value+1);
    const sync=(event:StorageEvent)=>{
      if (!event.key || event.key===sessionsKey) changed();
    };
    window.addEventListener('storage',sync);
    window.addEventListener('virelo-logins',changed);
    const timer=Number.isFinite(deadline) ? setTimeout(changed,Math.max(1,deadline-Date.now())) : undefined;
    return ()=>{
      window.removeEventListener('storage',sync);
      window.removeEventListener('virelo-logins',changed);
      clearTimeout(timer);
    };
  },[deadline,tick]);
  const offline=records.filter(row=>!online.some(active=>active.id===row.digest));
  if (!offline.length) return null;
  const title=t("Saved logins on offline devices");
  return <section className="session-table saved-logins">
    <h4>{title} <span>{offline.length}</span></h4>
    <div className="admin-table-scroll">
      <table className="admin-table" aria-label={title}>
        <thead><tr>
          <th scope="col">{t("User")}</th>
          <th scope="col">{t("Last IP address")}</th>
          <th scope="col">{t("Expires")}</th>
          <th scope="col" className="session-action">{t("Actions")}</th>
        </tr></thead>
        <tbody>{offline.map(row=>{
          const expiry=new Date(row.expires);
          const time=expiry.toLocaleString(locale,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
          return <tr key={row.digest} className="saved-login">
            <th scope="row">{row.name}</th>
            <td><bdi dir="ltr">{lastSessionIp(row.digest) ?? '—'}</bdi></td>
            <td><time dateTime={expiry.toISOString()}>{time}</time></td>
            <td className="session-action">
              <ConfirmationDialog triggerLabel={t("Sign out session")} title={t("Sign out this session?")}
                confirmLabel={t("Sign out session")} onConfirm={()=>signOutViewer(row.digest)}>
                <p>{row.name} · {t("Expires {value0}",{value0:expiry.toLocaleString(locale)})}</p>
                <p>{t("All tabs using this login will be signed out. Other logins will stay connected.")}</p>
              </ConfirmationDialog>
            </td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </section>;
}

type Props = {settings:HostingState; libraries:Library[]};

export function HostingAccounts({settings,libraries,onSharing}:Props & {onSharing:()=>void}) {
  useLocale();
  const {accounts,unlocked,active} = settings;
  const [search,setSearch] = useState('');
  const [selected,edit] = useState<Account|'new'|null>(null);
  const editing=selected==='new'||(selected && accounts.includes(selected)) ? selected : null;
  const known = new Set(libraries.map(libraryKey));
  const rows = accounts.map(user=>({
    id:user.name,username:user.name,avatar:user.avatar,displayName:user.displayName||user.name,isAdmin:user.name==='admin',enabled:user.enabled!==false,
    allLibraries:allLibraries(user),libraryIds:user.libraries.filter(id=>known.has(id))
  }));
  return <div id="settings-panel-accounts" className="settings-card settings-section">
    <AccountManagerPanel description={t("Manage viewer accounts and library access for WebRTC hosting.")}
      onAdd={unlocked && !editing ? ()=>edit('new') : undefined}>
      {!unlocked ? <HostSignIn settings={settings}/> : editing ?
        <ViewerEditor user={editing==='new'?undefined:editing} libraries={libraries} settings={settings} close={()=>edit(null)}/> :
        <>
          <AccountList users={rows} selfId="admin" search={search} onSearch={setSearch}
            onEdit={name=>edit(accounts.find(user=>user.name===name) ?? null)}/>
          <div className="account-editor-actions">
            <Button variant="secondary" onPress={onSharing}>{t("Sharing")}</Button>
            {!active && <ResetAccounts settings={settings}/>}
          </div>
        </>}
    </AccountManagerPanel>
  </div>;
}

function ViewerEditor({user,libraries,settings,close}:Props & {user?:Account;close:()=>void}) {
  const sessions=useOnlineSessions();
  const [tab,setTab] = useState('profile');
  const [avatar,setAvatar]=useState(user?.avatar);
  const [username,setUsername] = useState(user?.name ?? '');
  const [displayName,setDisplayName] = useState(user?.displayName ?? '');
  const [enabled,setEnabled] = useState(user?.enabled!==false);
  const [all,setAll] = useState(user?allLibraries(user):false);
  const [password,setPassword] = useState('');
  const [confirmation,setConfirmation] = useState('');
  const [selected,setSelected] = useState(user?.libraries ?? []);
  const [error,setError] = useState('');
  const [saving,setSaving] = useState(false);
  const admin = user?.name === 'admin';

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const name = username.trim();
    const invalid = (message:string) => {setTab('profile'); setError(message);};
    if (!name) return invalid('Enter a username.');
    if (settings.accounts.some(other=>other!==user && other.name.toLowerCase()===name.toLowerCase())) return invalid('This username is already in use.');
    if ((!user || password) && password.trim().length<12) return invalid('Use at least 12 characters.');
    if (password!==confirmation) return invalid('The passwords do not match.');
    setSaving(true);
    try {
      const credentials=user && !password ? user : await createAccount(name,password,selected);
      const next:Account={...credentials,collectionId:user?.collectionId ?? user?.salt ?? crypto.randomUUID(),avatar,name,displayName:displayName.trim()||name,enabled:admin||enabled,
        allLibraries:all,libraries:all?[]:selected,revision:crypto.randomUUID()};
      if (!form.isConnected) return;
      await settings.save(user ? settings.accounts.map(item=>item===user?next:item) : [...settings.accounts,next],admin ? password : undefined);
      close();
    } catch { setError('Could not update this account.'); }
    finally { setSaving(false); }
  }

  return <>
    <AllUsersButton onPress={close}/>
    <div className="account-editor">
      <h3>{user?t("Edit {value0}",{value0:user.displayName||user.name}):t("New user")}</h3>
      <AccountTabs tab={tab} onTab={setTab} tabs={user?[...accountTabs,{id:'activity',label:'Activity',icon:Eye}]:accountTabs}/>
      <div id="user-editor-panel" role="tabpanel" aria-labelledby={'user-tab-'+tab} tabIndex={0}>
        {user && tab==='activity' ? <>
          <OnlineSessions sessions={sessions.filter(s=>s.username===user.name)} onSignOut={signOutViewer}/>
          <SavedLogins accounts={[user]}/>
        </> :
        <form noValidate onSubmit={submit}>
          {tab==='profile' ? <><AccountIdentity avatar={avatar} onAvatar={setAvatar} editing={!!user} disabled={saving} username={username} maxLength={48} passwordMaxLength={256}
            onUsername={admin?undefined:setUsername} password={password} onPassword={setPassword}
            confirmation={confirmation} onConfirm={setConfirmation} hint={t("Use at least 12 characters.")}>
            <AccountDisplayName value={displayName} onChange={setDisplayName} disabled={saving}/>
          </AccountIdentity>
          {!admin && <AccountStatus enabled={enabled} onChange={setEnabled} disabled={saving}/>}</> :
            <LibraryAccess libraries={libraries.map(lib=>({...lib,id:libraryKey(lib),
                description:(settings.selection.includes(libraryKey(lib))?t("Included in hosting"):t("Not included in hosting"))+' · '+lib.path}))}
              all={all} onAll={setAll}
              selected={selected} disabled={saving} onChange={ids=>{setSelected(ids);setError('');}}/>}
          {user && <p className="account-notice">{t("Saving changes signs this user out on all devices. Previously downloaded or buffered content cannot be recalled.")}</p>}
          {error && <p role="alert" className="error-copy">{t(error)}</p>}
          <AccountActions editing={!!user} pending={saving} onCancel={close}/>
        </form>}
      </div>
      {user && !admin && !saving && tab==='profile' && <div className="admin-destructive">
        <ConfirmationDialog triggerLabel={t("Delete user")} title={t("Delete {value0}?",{value0:user.name})}
          confirmLabel={t("Delete user")} onConfirm={async()=>{
            await settings.save(settings.accounts.filter(account=>account!==user));
            close();
          }}>
          <p>{t("Original video files are never deleted.")}</p>
        </ConfirmationDialog>
      </div>}
    </div>
  </>;
}
