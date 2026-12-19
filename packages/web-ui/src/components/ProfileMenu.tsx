import { useState } from 'react';
import { Button, Popover } from '@heroui/react';
import { SignOut, UserCircle, type Icon } from '@phosphor-icons/react';
import { t, useLocale } from '@edition/i18n';
import { Avatar } from './Avatar';
import { AnchoredMenuPointer, anchoredMenuOffset } from './AnchoredMenuPointer';
import './ProfileMenu.css';

type Props = {
  user?: {username:string;displayName?:string;avatar?:string;isAdmin?:boolean};
  signIn?:()=>void;
  actions?:{label:string;icon:Icon;open:()=>void}[];
  signOut?:()=>void|Promise<void>;
};

export function ProfileMenu({user,signIn,actions,signOut}:Props) {
  useLocale();
  const [open,setOpen]=useState(false);
  const [pending,setPending]=useState(false);
  const [failed,setFailed]=useState(false);
  if (!user) return <Button isIconOnly variant="ghost" className="profile-trigger" aria-label={t("Sign in")} onPress={signIn}>
    <UserCircle size={28} aria-hidden="true"/>
  </Button>;
  const name=user.displayName||user.username;
  return <Popover isOpen={open} onOpenChange={value=>{setFailed(false);setOpen(value);}}>
    <Button isIconOnly variant="ghost" className="profile-trigger" aria-label={t("Profile")}>
      <Avatar name={user.username} value={user.avatar}/>
    </Button>
    <Popover.Content className="profile-popover" placement="bottom end" offset={anchoredMenuOffset} arrowBoundaryOffset={14}>
      <AnchoredMenuPointer/>
      <Popover.Dialog aria-label={t("Account")} className="profile-menu">
        <div className="profile-identity"><Avatar name={user.username} value={user.avatar} size={42}/>
          <div><strong>{name}</strong><small>{user.isAdmin?t("Administrator"):t("User")} · @{user.username}</small></div>
        </div>
        {actions?.map(({label,icon:ActionIcon,open})=>(
          <Button variant="ghost" key={label} onPress={()=>{setOpen(false);open();}}>
            <ActionIcon aria-hidden="true"/>{label}
          </Button>
        ))}
        <Button className="profile-signout" variant="ghost" isPending={pending} onPress={async()=>{
          setPending(true);
          try { await signOut?.(); setOpen(false); } catch { setFailed(true); }
          finally { setPending(false); }
        }}><SignOut aria-hidden="true"/>{t("Sign out")}</Button>
        {failed&&<p role="alert">{t("Could not sign out. Check the server connection and try again.")}</p>}
      </Popover.Dialog>
    </Popover.Content>
  </Popover>;
}
