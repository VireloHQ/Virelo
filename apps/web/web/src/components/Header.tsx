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
  const user=viewer ? {username:viewer.name,displayName:viewer.displayName,avatar:viewer.avatar} :
    admin ? {username:admin.name,displayName:admin.displayName,avatar:admin.avatar,isAdmin:true} : undefined;
  return <AppNavigation base="/app" account={<ProfileMenu user={user}
    signIn={host.openLogin} signOut={viewer?.logout ?? host.lock}
    actions={viewer ? [{label:t("Account"),open:settings('account')},{label:t("Sharing"),open:settings('sharing')}] :
      [{label:t("Connect to host"),open:host.openConnection},{label:t("Account Manager"),open:settings('accounts')},{label:t("Activity"),open:settings('activity')},
        {label:t("Sharing"),open:settings('sharing')}]}/>}/>;
}
