import { t, useLocale } from '@edition/i18n';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { Button, Input, Popover } from '@heroui/react';
import { CaretDown, MagnifyingGlass, Gear, X } from '@phosphor-icons/react';
import { useUIStore } from '../store';
import { HeaderNavLabel } from './HeaderNavLabel';

import { useNavigationLayout } from '../hooks/useNavigationLayout';
import { HEADER_ITEM_LABELS, type HeaderItemId } from '../utils/header-navigation';
import '../navigation-layout.css';

const browseItems:HeaderItemId[] = ['movies','series','library','shorts','live-tv'];
const savedItems:HeaderItemId[] = ['favorites','playlists'];

function HeaderMenu({icons,active,children}:{icons:boolean;active:boolean;children:(close:()=>void)=>ReactNode}) {
  const label=t("More");
  const [open,setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if (!open) return;
    const mobile = window.matchMedia('(max-width: 900px)');
    const closeOnMobile = () => { if (mobile.matches) setOpen(false); };
    // Non-modal popovers do not dismiss on pointer presses on non-focusable content.
    const closeOutside = ({target}:PointerEvent) => {
      if (target instanceof Node && !triggerRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false);
    };
    // A click in the Live TV frame moves focus without a parent pointer event.
    const closeOnFrameFocus = () => { if (document.activeElement instanceof HTMLIFrameElement) setOpen(false); };
    mobile.addEventListener('change',closeOnMobile);
    document.addEventListener('pointerdown',closeOutside,true);
    window.addEventListener('blur',closeOnFrameFocus);
    return ()=>{
      mobile.removeEventListener('change',closeOnMobile);
      document.removeEventListener('pointerdown',closeOutside,true);
      window.removeEventListener('blur',closeOnFrameFocus);
    };
  },[open]);
  return <Popover isOpen={open} onOpenChange={setOpen}>
    <Button ref={triggerRef} variant="ghost" className={active?'header-saved-trigger active':'header-saved-trigger'} onKeyDown={event=>{
      if (open && event.key==='Escape' && !event.nativeEvent.isComposing) {
        event.preventDefault(); event.stopPropagation(); setOpen(false);
      }
    }}>
      <span>{label}</span><CaretDown size={14} aria-hidden="true"/>
    </Button>
    <Popover.Content ref={panelRef} className="header-saved-popover" placement="bottom start" offset={4} crossOffset={-8} isNonModal
      shouldCloseOnInteractOutside={target=>!triggerRef.current?.contains(target)}>
      <Popover.Dialog className="header-saved-links" data-icons={icons} aria-label={label}>
        {children(()=>setOpen(false))}
      </Popover.Dialog>
    </Popover.Content>
  </Popover>;
}

export function AppNavigation({base,notifications,account}:{base:''|'/app';notifications?:ReactNode;account?:ReactNode}) {
  useLocale();
  const navigate = useNavigate();
  const pathname = useLocation({select:location=>location.pathname});
  const home: string = base || '/';
  const isHome = pathname === home || pathname === base+'/';
  const isFavorites = pathname === base+'/favorites';
  const searchDestination = base+(isFavorites?'/favorites':'/library');
  const layout = useNavigationLayout(s=>s.layout);
  const header = useNavigationLayout(s=>s.header);
  const homeFilter = useUIStore(s=>s.homeFilter);
  const setHomeFilter = useUIStore(s=>s.setHomeFilter);
  const search = useUIStore((s)=>isFavorites?s.favoriteSearch:s.search);
  const setSearch = useUIStore((s)=>isFavorites?s.setFavoriteSearch:s.setSearch);
  const searchOpen = useUIStore((s)=>isFavorites?s.favoriteSearchOpen:s.mobileSearchOpen);
  const setMobileSearchOpen = useUIStore((s)=>isFavorites?s.setFavoriteSearchOpen:s.setMobileSearchOpen);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchToggleRef = useRef<HTMLButtonElement>(null);
  const [animateSearch,setAnimateSearch] = useState(false);

  useEffect(() => {
    if (!searchOpen) return;
    const frame = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [searchOpen]);
  const selectHomeCategory = (category: 'movie' | 'series') => {
    setHomeFilter(category);
    if (!isHome) void navigate({to:home});
  };
  const activeItem = (id:HeaderItemId) => id==='movies'||id==='series'
    ? isHome&&homeFilter===(id==='movies'?'movie':'series')
    : pathname===base+'/'+id||pathname.startsWith(base+'/'+id+'/');
  const navItem = (id:HeaderItemId,onSelect?:()=>void) => {
    const label=<HeaderNavLabel section={id}>{t(HEADER_ITEM_LABELS[id])}</HeaderNavLabel>;
    if (id==='movies'||id==='series') return <button type="button" key={id} className="home-header-category"
      aria-pressed={activeItem(id)} onClick={()=>{selectHomeCategory(id==='movies'?'movie':'series');onSelect?.();}}>{label}</button>;
    return <Link key={id} to={base+'/'+id} search={id==='shorts'?{}:undefined}
      activeProps={{className:'active'}} onClick={onSelect}>{label}</Link>;
  };
  const menu = header.items.filter(item=>item.visible&&item.inMenu);
  const toggleSearch = () => {
    const nextOpen = !searchOpen;
    setMobileSearchOpen(nextOpen);
    if (nextOpen) void navigate({to:searchDestination});
    else setSearch('');
  };
  return (
    <header className={'topbar'+(isHome?' home-header':'')}>
      <div className="topbar-inner">
        <Link to={home} className="brand" aria-label={base?t("Virelo app home"):t("Virelo home")} onClick={()=>setHomeFilter('all')}>
          <span className="brand-mark"><img src="/virelo-icon-180.png?v=ribbon-3" alt="" width="42" height="42" decoding="async" /></span>
          <span className="brand-name">{t("Virelo")}</span>
        </Link>
        <nav className="desktop-nav" data-icons={header.icons} aria-label={t("Main navigation")}>
          <Link to={home} activeOptions={{exact:true}} activeProps={homeFilter==='all'?{className:'active'}:{'aria-current':false}} onClick={()=>setHomeFilter('all')}><HeaderNavLabel section="home">{t("Home")}</HeaderNavLabel></Link>
          {layout==='sidebar'?<>
            <div className="navigation-group" role="group" aria-label={t("Browse videos")}>
              <span className="navigation-group-label" aria-hidden="true">{t("Browse videos")}</span>
              {browseItems.map(id=>navItem(id))}
            </div>
            <div className="navigation-group" role="group" aria-label={t("Saved items")}>
              <span className="navigation-group-label" aria-hidden="true">{t("Saved items")}</span>
              {savedItems.map(id=>navItem(id))}
            </div>
          </>:<>
            {header.items.map(item=>item.visible&&!item.inMenu?navItem(item.id):null)}
            {menu.length>0&&<HeaderMenu icons={header.icons} active={menu.some(item=>activeItem(item.id))}>
              {close=>menu.map(item=>navItem(item.id,close))}
            </HeaderMenu>}
          </>}
        </nav>
        <div className="topbar-actions">
          {notifications}
          <div className={`header-search-shell ${searchOpen ? 'open' : ''}`} data-animate={animateSearch}
            onKeyDownCapture={event=>{
              if(event.key==='Escape'&&searchOpen){
                event.preventDefault();event.stopPropagation();setAnimateSearch(false);setMobileSearchOpen(false);setSearch('');
                searchToggleRef.current?.focus({preventScroll:true});
              }
            }}>
            <div className="header-search-motion">
              <MagnifyingGlass className="header-search-icon" aria-hidden="true"/>
              <Button
                ref={searchToggleRef}
                className="header-search-toggle"
                isIconOnly
                variant="ghost"
                aria-label={searchOpen ? t("Close search") : t("Search")}
                aria-expanded={searchOpen}
                onPressStart={event=>setAnimateSearch(event.pointerType==='mouse'||event.pointerType==='touch'||event.pointerType==='pen')}
                onPress={toggleSearch}
              >
                {searchOpen?<X size={20}/>:<><MagnifyingGlass size={20}/><span className="navigation-search-label">{t("Search")}</span></>}
              </Button>
              <Input
                className="header-search-input"
                aria-label={isFavorites ? t("Search favorites") : t("Search library")}
                placeholder={t("Search")}
                value={search}
                ref={searchInputRef}
                tabIndex={searchOpen ? 0 : -1}
                inert={!searchOpen}
                aria-hidden={!searchOpen}
                onChange={(e)=>setSearch(e.target.value)}
                onKeyDown={(e)=>{
                  if (e.key === 'Enter') void navigate({to:searchDestination});
                }}
              />
            </div>
          </div>
          <Button className="desktop-only icon-button settings-button" isIconOnly={layout!=='sidebar'} variant="ghost"
            aria-label={t("Settings")} aria-current={pathname===base+'/settings'?'page':undefined} onPress={()=>void navigate({to:base+'/settings'})}>
            <Gear size={28}/><span className="navigation-settings-label">{t("Settings")}</span>
          </Button>
          {account}
        </div>
      </div>
    </header>
  );
}
