import { Link } from '@tanstack/react-router';
import { LiveTv } from '@virelo/web-ui/components/LiveTv.tsx';
import { useAccount } from '../components/AccountSession';
import { t,useLocale } from '../i18n';
import { api } from '../api';

export function LiveTvView(){
  useLocale();
  const admin=useAccount()?.user.isAdmin;
  return <LiveTv service={api.liveTv} settingsLink={admin?<Link to="/settings" hash="live-tv">{t("Live TV settings")}</Link>:undefined}/>;
}
