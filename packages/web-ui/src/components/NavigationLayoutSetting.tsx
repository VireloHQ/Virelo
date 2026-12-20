import { t, useLocale } from '@edition/i18n';
import { useId, useState } from 'react';
import { Button, Checkbox, Switch } from '@heroui/react';
import { ArrowCounterClockwise, CaretDown } from '@phosphor-icons/react';
import { useNavigationLayout } from '../hooks/useNavigationLayout';
import { DEFAULT_HEADER, HEADER_ITEM_LABELS, moveHeaderItem } from '../utils/header-navigation';
import { HeaderNavLabel } from './HeaderNavLabel';
import { NavigationOrderList } from './NavigationOrderList';
import { Select } from './Select';

function HeaderSettings() {
  const header=useNavigationLayout(s=>s.header),updateHeader=useNavigationLayout(s=>s.updateHeader);
  const [open,setOpen]=useState(false);
  const panelId=useId();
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
        <p className="header-setup-note">{t("Drag to reorder. Check Menu to put a visible item in the header menu.")}</p>
        <div className="header-setup-columns" aria-hidden="true"><span>{t("Show")}</span><span>{t("Menu")}</span></div>
        <NavigationOrderList label={t("Header items")} items={header.items.map(({id,visible,inMenu})=>{
          const label=t(HEADER_ITEM_LABELS[id]);
          return {id,label,visible,content:<HeaderNavLabel section={id} showIcon={header.icons}>{label}</HeaderNavLabel>,
            extra:<Checkbox aria-label={t("Put {value0} in the menu",{value0:label})} variant="secondary"
              isSelected={inMenu} isDisabled={!visible}
              onChange={inMenu=>updateHeader(current=>({...current,items:current.items.map(row=>row.id===id?{...row,inMenu}:row)}))}>
              <Checkbox.Content><Checkbox.Control><Checkbox.Indicator/></Checkbox.Control></Checkbox.Content>
            </Checkbox>};
        })}
          onMove={(from,to)=>updateHeader(current=>({...current,items:moveHeaderItem(current.items,from,to)}))}
          onShow={(id,visible)=>updateHeader(current=>({...current,items:current.items.map(row=>row.id===id?{...row,visible}:row)}))}/>
        <div className="header-setup-footer"><Button variant="secondary" onPress={()=>updateHeader(()=>DEFAULT_HEADER)}><ArrowCounterClockwise aria-hidden="true"/>{t("Reset header")}</Button></div>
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
