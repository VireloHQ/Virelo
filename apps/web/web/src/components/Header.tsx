import { AppNavigation } from '@virelo/web-ui/components/AppNavigation.tsx';
import { Link } from '@tanstack/react-router';
import { CaretRight, UserCircle } from '@phosphor-icons/react';
import { viewer } from '../local-library';
import { t, useLocale } from '../i18n';

export function Header() {
  useLocale();
  return <AppNavigation base="/app" account={viewer &&
    <Link to="/app/settings" search={{section:'account'}} aria-label={t("Account")}>
      <span className="navigation-account-avatar"><UserCircle weight="duotone" aria-hidden="true"/></span>
      <span className="navigation-account-copy"><strong>{viewer.displayName||viewer.name}</strong></span>
      <CaretRight className="navigation-account-arrow" aria-hidden="true"/>
    </Link>}/>;
}
