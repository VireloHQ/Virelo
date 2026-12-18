import { Eye, PlugsConnected, QrCode, UserCircle, UsersThree } from '@phosphor-icons/react';
import { useNavigate } from '@tanstack/react-router';
import { AppNavigation } from '@virelo/web-ui/components/AppNavigation.tsx';
import { ProfileMenu } from '@virelo/web-ui/components/ProfileMenu.tsx';
import { viewer } from '../local-library';
import { t, useLocale } from '../i18n';
import { useHostingSettings } from '../hosting/HostAccess';

export function Header() {
  useLocale();
  const navigate=useNavigate();
  const host=useHostingSettings();
  const admin=host.unlocked && host.accounts[0];
  const settings=(section:string)=>()=>{void navigate({to:'/app/settings',search:{section}});};
  const user=viewer ? {username:viewer.name,displayName:viewer.displayName,avatar:viewer.avatar,isAdmin:viewer.name==='admin'} :
    admin ? {username:admin.name,displayName:admin.displayName,avatar:admin.avatar,isAdmin:true} : undefined;
  const sharing={label:t("Sharing"),icon:QrCode,open:settings('sharing')};
  const actions=viewer ? [
    {label:t("Account"),icon:UserCircle,open:settings('account')},
    sharing
  ] : [
    {label:t("Connect to host"),icon:PlugsConnected,open:host.openConnection},
    {label:t("Account Manager"),icon:UsersThree,open:settings('accounts')},
    {label:t("Activity"),icon:Eye,open:settings('activity')},
    sharing
  ];
  return <AppNavigation base="/app" account={<ProfileMenu user={user} actions={actions}
    signIn={host.openLogin} signOut={viewer?.logout ?? host.lock}/>}/>;
}
