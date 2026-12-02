import { t, useLocale } from '@edition/i18n';
import { useId, useState } from 'react';
import { Button, Switch } from '@heroui/react';
import { CaretDown, CaretUp } from '@phosphor-icons/react';
import { useNavigationLayout } from '../hooks/useNavigationLayout';
import { DEFAULT_HEADER, HEADER_ITEM_LABELS, reorderHeaderItems, type HeaderPlacement } from '../utils/header-navigation';
import { Select } from './Select';
import './NavigationLayoutSetting.css';

function HeaderSettings() {
  const header=useNavigationLayout(s=>s.header),updateHeader=useNavigationLayout(s=>s.updateHeader);
  const [open,setOpen]=useState(false);
  const panelId=useId();
  const placements = [
    {value:'header',label:t("Header")},{value:'menu',label:t("Menu")},{value:'hidden',label:t("Hidden")},
  ];
  return <div className="desktop-only">
    <div className="setting-row"><div className="setting-copy"><strong>{t("Header items")}</strong></div>
      <Button variant="secondary" aria-expanded={open} aria-controls={panelId} onPress={()=>setOpen(!open)}>
        {t("Customize")}<CaretDown className="header-setup-caret" aria-hidden="true"/>
      </Button>
    </div>
    <div id={panelId} hidden={!open} className="header-setup">
      {open&&<>
        <div className="header-setup-toolbar">
          <strong>{t("Show navigation icons")}</strong>
          <Switch aria-label={t("Show navigation icons")} isSelected={header.icons} onChange={icons=>updateHeader(value=>({...value,icons}))}>
            <Switch.Content><Switch.Control><Switch.Thumb/></Switch.Control></Switch.Content>
          </Switch>
        </div>
        <p className="header-setup-note">{t("Choose where each item appears. The order applies to both the header and its menu.")}</p>
        <ol className="header-setup-items" aria-label={t("Header items")}>
          {header.items.map(({id,placement},index)=>{
            const label=t(HEADER_ITEM_LABELS[id]);
            return <li key={id} className="header-setup-item">
              <span>{label}</span>
              <Select className="header-setup-placement" label={label} align="end" value={placement} options={placements}
                onChange={value=>updateHeader(current=>({...current,items:current.items.map(item=>item.id===id?{id,placement:value as HeaderPlacement}:item)}))}/>
              <div className="header-setup-order">
                {([-1,1] as const).map(offset=>{
                  const blocked=index+offset<0||index+offset>=header.items.length;
                  const Icon=offset===-1?CaretUp:CaretDown;
                  return <Button key={offset} isIconOnly variant="ghost" aria-disabled={blocked}
                    aria-label={offset===-1?t("Move {value0} up",{value0:label}):t("Move {value0} down",{value0:label})}
                    onPress={event=>{
                      if (blocked) return;
                      const target=event.target;
                      updateHeader(current=>({...current,items:reorderHeaderItems(current.items,id,offset)}));
                      if (target instanceof HTMLButtonElement) requestAnimationFrame(()=>target.focus({preventScroll:true}));
                    }}><Icon aria-hidden="true"/></Button>;
                })}
              </div>
            </li>;
          })}
        </ol>
        <div className="header-setup-footer"><Button variant="ghost" onPress={()=>updateHeader(()=>DEFAULT_HEADER)}>{t("Reset header")}</Button></div>
      </>}
    </div>
  </div>;
}

export function NavigationLayoutSetting() {
  useLocale();
  const layout=useNavigationLayout(s=>s.layout),setLayout=useNavigationLayout(s=>s.setLayout);
  return <><div className="setting-row desktop-only"><div className="setting-copy"><div>
    <strong>{t("Navigation layout")}</strong><p>{t("Choose a header or sidebar on desktop.")}</p>
  </div></div>
    <Select className="settings-picker" label={t("Navigation layout")} value={layout} align="end"
      options={[{value:'header',label:t("Header")},{value:'sidebar',label:t("Sidebar")}]}
      onChange={value=>setLayout(value==='sidebar'?'sidebar':'header')}/>
  </div>{layout==='header'&&<HeaderSettings/>}</>;
}
