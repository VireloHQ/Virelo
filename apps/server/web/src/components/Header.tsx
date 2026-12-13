import { UserCircle, UsersThree } from '@phosphor-icons/react';
import { useNavigate } from '@tanstack/react-router';
import { AppNavigation } from '@virelo/web-ui/components/AppNavigation.tsx';
import { ProfileMenu } from '@virelo/web-ui/components/ProfileMenu.tsx';
import { useAccount } from './AccountSession';
import { NotificationBell } from './Notifications';
import { t, useLocale } from '../i18n';

export function Header() {
  useLocale();
  const session=useAccount();
  const navigate=useNavigate();
  const settings=(hash:string)=>()=>{void navigate({to:'/settings',hash});};
  return <AppNavigation base="" notifications={<NotificationBell/>} account={session &&
    <ProfileMenu user={session.user} signOut={session.logout} actions={[
      {label:t("Account"),icon:UserCircle,open:settings('account')},
      ...(session.user.isAdmin?[{label:t("Account Manager"),icon:UsersThree,open:settings('accounts')}]:[])
    ]}/>}/>;
}
