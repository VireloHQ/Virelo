import { useState, type ReactNode } from 'react';
import { Button, Input } from '@heroui/react';
import { ArrowLeft, Folders, MagnifyingGlass, PencilSimple, Plus, ShieldCheck, UserCircle, UsersThree, type Icon } from '@phosphor-icons/react';
import { t, useLocale } from '@edition/i18n';
import { AccountToggle } from './AccountToggle';
import { Avatar } from './Avatar';
import { AvatarPicker } from './AvatarPicker';
import './AccountForm.css';
import './AccountManager.css';

export const accountSection = {
  id:'accounts', label:'Account Manager', description:'Users, access and personal data', icon:UsersThree, group:'Admin'
} as const;

export function AccountManagerPanel({description,onAdd,children}:{
  description:string; onAdd?:()=>void; children:ReactNode;
}) {
  useLocale();
  return <section className="account-manager" aria-labelledby="settings-title-accounts">
    <div className="account-manager-head">
      <div><h2 id="settings-title-accounts" tabIndex={-1}>{t("Account Manager")}</h2><p>{description}</p></div>
      {onAdd && <Button onPress={onAdd}><Plus aria-hidden="true"/> {t("Add user")}</Button>}
    </div>
    {children}
  </section>;
}

interface UserRow<Id> {
  id:Id; username:string; displayName?:string; avatar?:string; isAdmin:boolean;
  allLibraries:boolean; libraryIds:readonly (string|number)[]; enabled?:boolean;
}

export function AccountList<Id extends string|number>({users,selfId,search,onSearch,onEdit,showStatus=true}:{
  users?:UserRow<Id>[]; selfId:Id; search:string; onSearch:(value:string)=>void;
  onEdit?:(id:Id)=>void; showStatus?:boolean;
}) {
  useLocale();
  const matches = users?.filter(user=>((user.displayName??'')+' '+user.username).toLowerCase().includes(search.toLowerCase()));
  return <>
    <div className="account-list-tools">
      <span>{t('{count} users',{count:users?.length??0})}</span>
      <label className="account-search"><MagnifyingGlass aria-hidden="true"/><Input aria-label={t("Search users")} placeholder={t("Search users")} value={search} onChange={event=>onSearch(event.target.value)}/></label>
    </div>
    <div className="admin-table-scroll"><table className="admin-table account-users">
      <thead><tr>
        <th scope="col">{t("User")}</th><th scope="col">{t("Role")}</th><th scope="col">{t("Library access")}</th>
        {showStatus && <th scope="col">{t("Status")}</th>}
        <th scope="col"><span className="sr-only">{t("Actions")}</span></th>
      </tr></thead>
      <tbody>
        {matches?.map(user=>{
          const role = user.isAdmin?t("Admin"):t("User");
          const status = user.enabled?t("Enabled"):t("Disabled");
          const count = user.libraryIds.length;
          const name = user.displayName || user.username;
          return <tr key={user.id}>
            <th scope="row">
              <div className="profile-identity"><Avatar name={user.username} value={user.avatar} size={36}/><div>
              <strong>{name}{user.id===selfId&&<span className="account-you">{t("You")}</span>}</strong>
              {user.displayName && <small>@{user.username}</small>}
              <small className="account-mobile-summary">{role} · {showStatus && <>{status} · </>}{user.allLibraries?t("All libraries"):t('{count} libraries',{count})}</small>
              </div></div>
            </th>
            <td><span className="account-role-badge">{user.isAdmin?<ShieldCheck aria-hidden="true"/>:<UserCircle aria-hidden="true"/>}{role}</span></td>
            <td>{user.allLibraries?t("All libraries"):t("{value0} selected",{value0:count})}</td>
            {showStatus && <td><span className={'account-enabled-status'+(user.enabled?' enabled':'')}>{status}</span></td>}
            <td>{onEdit && <Button variant="secondary" aria-label={t("Edit {value0}",{value0:name})} onPress={()=>onEdit(user.id)}><PencilSimple aria-hidden="true"/> {t("Edit")}</Button>}</td>
          </tr>;
        })}
        {matches?.length===0 && <tr><td colSpan={showStatus?5:4}>{t("No matching users.")}</td></tr>}
      </tbody>
    </table></div>
  </>;
}

export const accountTabs = [{id:'profile',label:'Profile',icon:UserCircle},{id:'libraries',label:'Libraries',icon:Folders}];
export function AccountTabs({tab,onTab,tabs=accountTabs}:{
  tab:string; onTab:(id:string)=>void; tabs?:{id:string;label:string;icon:Icon}[];
}) {
  useLocale();
  return <div className="account-editor-tabs" role="tablist" aria-label={t("User settings")} onKeyDown={event=>{
    const index=tabs.findIndex(item=>item.id===tab);
    let next=index;
    if(event.key==='ArrowRight')next=(index+1)%tabs.length;
    else if(event.key==='ArrowLeft')next=(index+tabs.length-1)%tabs.length;
    else if(event.key==='Home')next=0;
    else if(event.key==='End')next=tabs.length-1;
    else return;
    event.preventDefault();
    onTab(tabs[next].id);
    document.getElementById('user-tab-'+tabs[next].id)?.focus();
  }}>{tabs.map(item=><button key={item.id} id={'user-tab-'+item.id} type="button" role="tab" aria-selected={tab===item.id} tabIndex={tab===item.id?0:-1} aria-controls="user-editor-panel" onClick={()=>onTab(item.id)}><item.icon aria-hidden="true"/>{t(item.label)}</button>)}</div>;
}

export function AllUsersButton({onPress}:{onPress:()=>void}) {
  return <Button variant="secondary" onPress={onPress}><ArrowLeft aria-hidden="true"/> {t("All users")}</Button>;
}

export function AccountIdentity({avatar,onAvatar,username,onUsername,maxLength=64,password,onPassword,confirmation,onConfirm,editing,disabled,children,hint,passwordMaxLength}:{
  avatar?:string;onAvatar:(value:string)=>void;username:string; onUsername?:(name:string)=>void; maxLength?:number; password:string; onPassword:(password:string)=>void;
  confirmation:string; onConfirm:(password:string)=>void; editing:boolean; disabled:boolean; children?:ReactNode; hint?:string; passwordMaxLength?:number;
}) {
  useLocale();
  return <fieldset className="account-permissions account-identity" disabled={disabled}><legend>{t("Profile")}</legend>
    <div className="account-form">
      <AvatarPicker value={avatar} name={username} disabled={disabled} onChange={onAvatar}/>
      <label htmlFor="managed-username">{t("Username")}</label>
      <Input id="managed-username" name="username" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={maxLength} value={username} readOnly={!onUsername} onChange={event=>onUsername?.(event.target.value)} disabled={disabled}/>
      {children}
      <label htmlFor="managed-password">{editing?t("Reset password"):t("Password")}</label>
      <Input id="managed-password" name="password" type="password" maxLength={passwordMaxLength} autoComplete="new-password" value={password} onChange={event=>onPassword(event.target.value)} disabled={disabled}/>
      {editing&&<small>{t("Leave blank to keep the current password. ")}</small>}
      {hint&&<small>{hint}</small>}
      <label htmlFor="managed-confirm-password">{t("Confirm password")}</label>
      <Input id="managed-confirm-password" name="confirm" type="password" maxLength={passwordMaxLength} autoComplete="new-password" value={confirmation} onChange={event=>onConfirm(event.target.value)} disabled={disabled}/>
    </div>
  </fieldset>;
}

export function AccountActions({editing,pending,onCancel}:{editing:boolean; pending:boolean; onCancel:()=>void}) {
  return <div className="account-editor-actions">
    <Button type="submit" isPending={pending} isDisabled={pending}>{editing?t("Save user"):t("Create user")}</Button>
    <Button variant="secondary" isDisabled={pending} onPress={onCancel}>{t("Cancel")}</Button>
  </div>;
}

export function AccountDisplayName({value,onChange,disabled}:{value:string;onChange:(value:string)=>void;disabled:boolean}) {
  return <><label htmlFor="managed-display-name">{t("Display name")}</label>
    <Input id="managed-display-name" maxLength={80} value={value} onChange={event=>onChange(event.target.value)} disabled={disabled}/></>;
}

export function AccountStatus({enabled,onChange,disabled,children}:{
  enabled:boolean;onChange:(value:boolean)=>void;disabled:boolean;children?:ReactNode;
}) {
  return <fieldset className="account-permissions" disabled={disabled}><legend>{t("Role and status")}</legend>
    {children}
    <AccountToggle title={t("Account enabled")} checked={enabled} disabled={disabled} onChange={onChange}
      description={t("Disabling signs this user out and blocks further access.")}/>
  </fieldset>;
}

export function LibraryAccess<Id extends string|number>({libraries,selected,onChange,disabled,all,onAll,title,notice}:{
  libraries:{id:Id; label:string; path:string; persistent:number|boolean; disabled?:boolean; description?:string}[];
  selected:Id[]; onChange:(ids:Id[])=>void; disabled?:boolean; all?:boolean; onAll?:(value:boolean)=>void;
  title?:string; notice?:string;
}) {
  useLocale();
  const [search,setSearch]=useState('');
  return <fieldset className="account-permissions" disabled={disabled}>
    <legend>{title ?? t("Library access")}</legend>
    {onAll && <AccountToggle title={t("All libraries, including future additions")} checked={!!all} onChange={onAll}/>}
    {!all && <>
      <p className="account-notice">{notice ?? t("Only selected libraries are visible. No selection means no library access.")}</p>
      {!libraries.length ? <p className="account-notice">{t("Add a library in Settings → Libraries first.")}</p> :
        <Input aria-label={t("Find a library")} placeholder={t("Find a library")} value={search} onChange={event=>setSearch(event.target.value)}/>}
      {libraries.filter(lib=>(lib.label+' '+lib.path).toLowerCase().includes(search.toLowerCase())).map(lib=>
        <AccountToggle key={lib.id} title={lib.label} description={lib.description ?? t(lib.persistent?'Saved library':'Temporary')+' · '+lib.path}
          checked={selected.includes(lib.id)} disabled={disabled || lib.disabled}
          onChange={value=>onChange(value?[...selected,lib.id]:selected.filter(id=>id!==lib.id))}/>)}
    </>}
  </fieldset>;
}
