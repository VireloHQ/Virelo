import { t } from '@edition/i18n';
import { buttonVariants } from '@heroui/react';
import { Broadcast, CaretRight, Queue } from '@phosphor-icons/react';
import { Link } from '@tanstack/react-router';
import { useNavigationLayout } from '../hooks/useNavigationLayout';
import { HEADER_ITEM_LABELS } from '../utils/header-navigation';
import './LibraryShortcuts.css';

export function LibraryShortcuts({base}:{base:''|'/app'}) {
  const layout = useNavigationLayout(s=>s.layout);
  const items = useNavigationLayout(s=>s.header.items);
  return ([['playlists',Queue],['live-tv',Broadcast]] as const).map(([id,Icon])=>{
    const inDesktopNavigation = layout==='sidebar' || items.some(item=>item.id===id&&item.visible);
    return <Link key={id} to={base+'/'+id} className={buttonVariants({variant:'secondary',className:inDesktopNavigation?'library-playlists-link library-shortcut-mobile':'library-playlists-link'})}>
      <Icon aria-hidden="true"/><span>{t(HEADER_ITEM_LABELS[id])}</span><CaretRight aria-hidden="true"/>
    </Link>;
  });
}
