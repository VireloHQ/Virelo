import { useState, type FormEvent } from 'react';
import { Button } from '@heroui/react';
import { AccountActions, AccountIdentity, AccountList, AccountManagerPanel, AccountTabs, AllUsersButton, LibraryAccess } from '@virelo/web-ui/components/AccountManager.tsx';
import { ConfirmationDialog } from '@virelo/web-ui/components/ConfirmationDialog.tsx';
import { t, useLocale } from '../i18n';
import type { Library } from '../types';
import { createAccount, libraryKey, type Account } from './accounts';
import { HostSignIn, ResetAccounts, type HostingState } from './HostingSettings';

type Props = {settings:HostingState; libraries:Library[]};

export function HostingAccounts({settings,libraries,onSharing}:Props & {onSharing:()=>void}) {
  useLocale();
  const {accounts,unlocked,active} = settings;
  const [search,setSearch] = useState('');
  const [editing,edit] = useState<Account|'new'|null>(null);
  const known = new Set(libraries.map(libraryKey));
  const rows = accounts.map(user=>({
    id:user.name,username:user.name,isAdmin:user.name==='admin',
    allLibraries:user.name==='admin',libraryIds:user.libraries.filter(id=>known.has(id))
  }));
  return <div id="settings-panel-accounts" className="settings-card settings-section">
    <AccountManagerPanel description={active?t("Stop hosting to change accounts or library access."):t("Manage viewer accounts and library access for WebRTC hosting.")}
      onAdd={unlocked && !active && !editing ? ()=>edit('new') : undefined}>
      {!unlocked ? <HostSignIn settings={settings}/> : editing && !active ?
        <ViewerEditor user={editing==='new'?undefined:editing} libraries={libraries} settings={settings} close={()=>edit(null)}/> :
        <>
          <AccountList users={rows} selfId="admin" search={search} onSearch={setSearch} showStatus={false}
            onEdit={active?undefined:name=>edit(accounts.find(user=>user.name===name) ?? null)}/>
          <div className="account-editor-actions">
            <Button variant="secondary" onPress={onSharing}>{t("Sharing")}</Button>
            {!active && <ResetAccounts settings={settings}/>}
          </div>
        </>}
    </AccountManagerPanel>
  </div>;
}

function ViewerEditor({user,libraries,settings,close}:Props & {user?:Account;close:()=>void}) {
  const [tab,setTab] = useState('profile');
  const [username,setUsername] = useState(user?.name ?? '');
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
    if (!user && !selected.length) {
      setTab('libraries');
      return setError('Select at least one library for the new user.');
    }
    setSaving(true);
    try {
      const next = user && !password ? {...user,name,libraries:selected} : await createAccount(name,password,selected);
      if (!form.isConnected) return;
      settings.save(user ? settings.accounts.map(item=>item===user?next:item) : [...settings.accounts,next]);
      close();
    } catch { setError('Could not update this account.'); }
    finally { setSaving(false); }
  }

  return <>
    <AllUsersButton onPress={close}/>
    <div className="account-editor">
      <h3>{user?t("Edit {value0}",{value0:user.name}):t("New user")}</h3>
      {!admin && <AccountTabs tab={tab} onTab={setTab}/>}
      <div id="user-editor-panel" role={admin?undefined:'tabpanel'} aria-labelledby={admin?undefined:'user-tab-'+tab} tabIndex={admin?undefined:0}>
        <form noValidate onSubmit={submit}>
          {tab==='profile' ? <AccountIdentity editing={!!user} disabled={saving} username={username} maxLength={48} passwordMaxLength={256}
            onUsername={admin?undefined:setUsername} password={password} onPassword={setPassword}
            confirmation={confirmation} onConfirm={setConfirmation} hint={t("Use at least 12 characters.")}/> :
            <LibraryAccess libraries={libraries.map(lib=>({...lib,id:libraryKey(lib)}))}
              selected={selected} disabled={saving} onChange={ids=>{setSelected(ids);setError('');}}/>}
          {error && <p role="alert" className="error-copy">{t(error)}</p>}
          <AccountActions editing={!!user} pending={saving} onCancel={close}/>
        </form>
      </div>
      {user && !admin && !saving && tab==='profile' && <div className="admin-destructive">
        <ConfirmationDialog triggerLabel={t("Delete user")} title={t("Delete {value0}?",{value0:user.name})}
          confirmLabel={t("Delete user")} onConfirm={async()=>{
            settings.save(settings.accounts.filter(account=>account!==user));
            close();
          }}>
          <p>{t("Original video files are never deleted.")}</p>
        </ConfirmationDialog>
      </div>}
    </div>
  </>;
}
