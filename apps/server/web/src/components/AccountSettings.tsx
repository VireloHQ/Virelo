import { AvatarPicker } from '@virelo/web-ui/components/AvatarPicker.tsx';
import { Trans } from '@virelo/web-ui/i18n/Trans.tsx';
import { t, useLocale } from '../i18n';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Input } from '@heroui/react';
import { Database, Eye, ShieldCheck } from '@phosphor-icons/react';
import { api } from '../api';
import { useAccount } from './AccountSession';
import { ConfirmationDialog } from '@virelo/web-ui/components/ConfirmationDialog.tsx';
import { AccountToggle } from '@virelo/web-ui/components/AccountToggle.tsx';
import { AccountManagerPanel, AccountList, AccountIdentity, AccountDisplayName, AccountStatus, AccountTabs, accountTabs, AccountActions, AllUsersButton, LibraryAccess } from '@virelo/web-ui/components/AccountManager.tsx';
import { ActivityView, ManagedUserData } from './AccountAdministration';
import type { Account, AccountPermissions } from '../../../src/auth-types';
import type { Library } from '../types';

export function AccountProfile() {
  useLocale();
  const session = useAccount();
  const [avatar,setAvatar]=useState(session?.user.avatar);
  const [username,setUsername] = useState(session?.user.username || ''), [displayName,setDisplayName] = useState(session?.user.displayName || '');
  const [currentPassword,setCurrentPassword] = useState(''), [password,setPassword] = useState(''), [confirmation,setConfirmation] = useState('');
  const [error,setError] = useState(''), [message,setMessage] = useState(''), [pending,setPending] = useState(false);
  const busy = useRef(false);
  if (!session) return null;
  const submit = async () => {
    if (busy.current) return;
    setError(''); setMessage('');
    if (password && password !== confirmation) {setError('The new passwords do not match.');return;}
    if (!currentPassword) {setError('Enter your current password to save changes.');return;}
    busy.current = true; setPending(true);
    try {
      await api.updateAccount({avatar,username,displayName,currentPassword,password:password||undefined});
      setCurrentPassword('');setPassword('');setConfirmation('');setMessage('Account updated. Other sessions have been signed out.');
      await session.refresh();
    } catch (error) {setError(error instanceof Error?error.message:'Could not update this account.');}
    finally {busy.current=false;setPending(false);}
  };
  return <section className="account-profile" aria-labelledby="settings-title-account">
    <div className="account-profile-header"><div><h2 id="settings-title-account" tabIndex={-1}>{session.user.displayName}</h2><p>{session.user.isAdmin?t("Administrator"):t("User")} · @{session.user.username}</p></div>
      <Button variant="secondary" isDisabled={pending} onPress={()=>{setError('');void session.logout().catch(()=>setError('Could not sign out. Check the server connection and try again.'));}}>{t("Sign out")}</Button></div>
    <form className="account-form" noValidate onSubmit={event=>{event.preventDefault();void submit();}}>
      <AvatarPicker value={avatar} name={username} disabled={pending} onChange={setAvatar}/>
      <label htmlFor="account-name">{t("Display name")}</label><Input id="account-name" autoComplete="nickname" value={displayName} onChange={event=>setDisplayName(event.target.value)} maxLength={80} disabled={pending}/>
      <label htmlFor="account-username">{t("Username")}</label><Input id="account-username" autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={event=>setUsername(event.target.value)} maxLength={64} disabled={pending}/>
      <label htmlFor="account-current-password">{t("Current password")}</label><Input id="account-current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={event=>setCurrentPassword(event.target.value)} disabled={pending}/>
      <label htmlFor="account-new-password">{t("New password")}</label><Input id="account-new-password" type="password" autoComplete="new-password" value={password} onChange={event=>setPassword(event.target.value)} disabled={pending}/><small>{t("Leave blank to keep your password. A PIN is also accepted.")}</small>
      <label htmlFor="account-confirm-password">{t("Confirm new password")}</label><Input id="account-confirm-password" type="password" autoComplete="new-password" value={confirmation} onChange={event=>setConfirmation(event.target.value)} disabled={pending}/>
      <p className="account-notice">{t("Account changes sign out other devices. Favorites, watch history and playlists belong to this account. Server administrators can clear account data; activity is logged only when the monitoring notice is shown.")}</p>
      {error&&<p className="error-copy" role="alert">{t(error)}</p>}{message&&<p role="status">{t(message)}</p>}
      <Button type="submit" isPending={pending} isDisabled={pending}>{t("Save account")}</Button>
    </form>
  </section>;
}

const permissions: Array<{key:keyof AccountPermissions;title:string;description:string}> = [
  {key:'play',title:'Play videos',description:'Allow video playback in the player and Shorts.'},
  {key:'download',title:'Download original videos',description:'Allow this user to save videos they can play. Copies saved on a device cannot be revoked.'},
  {key:'transcode',title:'Convert audio and video',description:'Allow quality changes and compatibility conversion, which may use significant CPU. When disabled, playback uses original quality and default audio.'},
  {key:'manageLibraries',title:'Add and remove libraries',description:'Trust this user to access folders readable by the server. New folders are shared with accounts that can access all libraries.'},
  {key:'scanLibraries',title:'Scan libraries',description:'Scan only the libraries this account can view.'},
  {key:'manageMetadata',title:'Edit video metadata',description:'Refresh or clear metadata for accessible videos. Changes are shared with other viewers.'}
];
const viewerPermissions:AccountPermissions = {play:true,transcode:true,manageLibraries:false,scanLibraries:false,manageMetadata:false,download:false};

export function AccountManager() {
  useLocale();
  const session = useAccount(), client = useQueryClient();
  const users = useQuery({queryKey:['accounts'],queryFn:api.accounts,enabled:Boolean(session?.user.isAdmin),staleTime:0});
  const libraries = useQuery({queryKey:['account-libraries'],queryFn:api.accountLibraries,enabled:Boolean(session?.user.isAdmin)});
  const [selected,setSelected] = useState<number|'new'|null>(null);
  const [search,setSearch]=useState('');
  const [tab,setTab]=useState('profile');
  const select=(id:number|'new'|null)=>{setSelected(id);setTab('profile');};
  if (!session?.user.isAdmin) return null;
  const current = typeof selected === 'number' ? users.data?.find(user=>user.id===selected) : undefined;
  const changed = async (user?:Account) => {
    setSelected(user?.id ?? null);
    await client.invalidateQueries({queryKey:['accounts']});
    if (user?.id === session.user.id) await session.refresh();
  };
  return <AccountManagerPanel description={t("Users, library access and personal data. Server-wide options are in Admin.")} onAdd={selected===null?()=>select('new'):undefined}>
    {(users.isPending||libraries.isPending)&&<p role="status">{t("Loading accounts…")}</p>}
    {(users.error||libraries.error)&&<p role="alert" className="error-copy"><Trans message="Could not load accounts. {value0}" values={{value0:<button type="button" onClick={()=>{void users.refetch();void libraries.refetch();}}>{t("Try again")}</button>}}/></p>}
    {selected===null&&<>
      <AccountList users={users.data} selfId={session.user.id} search={search} onSearch={setSearch} onEdit={select}/>
      <p className="account-notice">{t("Administrators manage all accounts and library permissions, even when their own library browsing is restricted. Only promote people you trust.")}</p>
    </>}
    {(selected==='new'||current)&&libraries.data&&<><AllUsersButton onPress={()=>select(null)}/><AccountEditor key={selected+':'+(current?.revision??0)} user={current} libraries={libraries.data} selfId={session.user.id} tab={tab} onTab={setTab} onSaved={changed} onCancel={()=>select(null)}/></>}
    {typeof selected==='number'&&users.data&&!current&&<p className="admin-information"><Trans message="This account is no longer available. {value0}" values={{value0:<button type="button" onClick={()=>select(null)}>{t("Return to users")}</button>}}/></p>}
  </AccountManagerPanel>;
}

const editorTabs=[...accountTabs,{id:'permissions',label:'Permissions',icon:ShieldCheck},{id:'data',label:'Data',icon:Database},{id:'activity',label:'Activity',icon:Eye}];
function AccountEditor({user,libraries,selfId,tab,onTab,onSaved,onCancel}: {user?:Account;libraries:Library[];selfId:number;tab:string;onTab:(id:string)=>void;onSaved:(user?:Account)=>Promise<void>;onCancel:()=>void}) {
  useLocale();
  const client=useQueryClient();
  const [draft,setDraft] = useState<Omit<Account,'id'|'createdAt'|'revision'>&{revision?:number}>(()=>user ?? {username:'',displayName:'',isAdmin:false,enabled:true,allLibraries:false,libraryIds:[] as number[],permissions:{...viewerPermissions}});
  const [password,setPassword] = useState(''), [confirmation,setConfirmation] = useState(''), [error,setError] = useState('');
  const tabs=user?editorTabs:editorTabs.slice(0,3);
  const save = useMutation({mutationFn:()=>api.saveAccount({...draft,displayName:draft.displayName.trim()||draft.username,password:password||undefined},user?.id),onSuccess:async result=>{setPassword('');setConfirmation('');await onSaved(result);}});
  const submit = () => {
    setError('');
    if(!draft.username.trim()){onTab('profile');setError('Enter a username.');return;}
    if ((!user || password) && password !== confirmation) {onTab('profile');setError('The passwords do not match.');return;}
    if (!user && !password) {onTab('profile');setError('Set a password for the new account.');return;}
    save.mutate();
  };
  return <div className="account-editor"><h3>{user?t("Edit {value0}", { value0: user.displayName }):t("New user")}</h3>
    <AccountTabs tabs={tabs} tab={tab} onTab={onTab}/>
    <div id="user-editor-panel" role="tabpanel" aria-labelledby={'user-tab-'+tab} tabIndex={0}>
    {user&&tab==='data'?<ManagedUserData user={user}/>:user&&tab==='activity'?<ActivityView userId={user.id}/>:<form noValidate onSubmit={event=>{event.preventDefault();if(!save.isPending)submit();}}>
      {tab==='profile'&&<><AccountIdentity avatar={draft.avatar} onAvatar={avatar=>setDraft({...draft,avatar})} editing={!!user} disabled={save.isPending}
        username={draft.username} onUsername={username=>setDraft({...draft,username})}
        password={password} onPassword={setPassword} confirmation={confirmation} onConfirm={setConfirmation}>
        <AccountDisplayName value={draft.displayName} onChange={displayName=>setDraft({...draft,displayName})} disabled={save.isPending}/>
      </AccountIdentity>
      <AccountStatus enabled={draft.enabled} onChange={enabled=>setDraft({...draft,enabled})} disabled={save.isPending}>
      <AccountToggle title={t("Administrator")} checked={draft.isAdmin} disabled={save.isPending} onChange={value=>setDraft({...draft,isAdmin:value,permissions:value?draft.permissions:{...viewerPermissions}})} description={t("Allow account management and server configuration. This is full administrative trust, not just library access.")}/>
      </AccountStatus></>}
      {tab==='libraries'&&<LibraryAccess libraries={libraries} disabled={save.isPending}
        all={draft.allLibraries} onAll={allLibraries=>setDraft({...draft,allLibraries})}
        selected={draft.libraryIds} onChange={libraryIds=>setDraft({...draft,libraryIds})}/>}
      {tab==='permissions'&&<fieldset className="account-permissions" disabled={save.isPending}><legend>{t("Allowed actions")}</legend>
        {draft.isAdmin?<p className="account-notice">{t("Administrators can perform all actions. Library browsing still follows the Libraries tab.")}</p>:permissions.map(permission=><AccountToggle key={permission.key} title={t(permission.title)} description={t(permission.description)} checked={draft.permissions[permission.key]} onChange={value=>setDraft({...draft,permissions:{...draft.permissions,[permission.key]:value}})}/>)}</fieldset>}
      {user&&<p className="account-notice">{t(user.id===selfId?'Saving changes signs this user out on all devices, including this session. Previously downloaded or buffered content cannot be recalled.':'Saving changes signs this user out on all devices. Previously downloaded or buffered content cannot be recalled.')}</p>}
      {(error||save.error)&&<p className="error-copy" role="alert">{t(error||save.error?.message||'')}</p>}
      {user&&save.error&&<Button variant="secondary" onPress={()=>void client.invalidateQueries({queryKey:['accounts']})}>{t("Reload user")}</Button>}
      <AccountActions editing={!!user} pending={save.isPending} onCancel={onCancel}/>
    </form>}
    </div>
    {user&&tab==='profile'&&user.id!==selfId&&<div className="admin-destructive"><ConfirmationDialog triggerLabel={t("Delete user")} title={t("Delete {value0}?", { value0: user.displayName })} confirmLabel={t("Delete user")} onConfirm={async()=>{await api.deleteAccount(user.id);await onSaved();}}><p>{t("Remove this account, its favorites, watch history, playlists and activity logs. A record of this deletion may remain in the administrator's log. Video files and libraries are never deleted.")}</p></ConfirmationDialog></div>}
  </div>;
}
