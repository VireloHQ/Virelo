import { t, useLocale } from '@edition/i18n';
import { useId, useRef, useState } from 'react';
import { Button, Checkbox, Switch } from '@heroui/react';
import { ArrowCounterClockwise, CaretDown, DotsSixVertical } from '@phosphor-icons/react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useNavigationLayout } from '../hooks/useNavigationLayout';
import { DEFAULT_HEADER, HEADER_ITEM_LABELS, moveHeaderItem, type HeaderItem } from '../utils/header-navigation';
import { HeaderNavLabel } from './HeaderNavLabel';
import { Select } from './Select';
import './NavigationLayoutSetting.css';

function HeaderSettingsRow({item,icons,onChange}:{item:HeaderItem;icons:boolean;onChange:(patch:Partial<Omit<HeaderItem,'id'>>)=>void}) {
  const {id,visible,inMenu}=item;
  const label=t(HEADER_ITEM_LABELS[id]);
  const {attributes,listeners,setNodeRef,setActivatorNodeRef,transform,transition,isDragging}=useSortable({id});
  return <li ref={setNodeRef} className="header-setup-item" data-header-item={id} data-dragging={isDragging}
    style={{transform:transform?CSS.Translate.toString({...transform,x:0}):undefined,transition}}>
    <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} className="header-setup-grip"
      aria-label={t("Reorder {value0}",{value0:label})} title={t("Drag to reorder")}><DotsSixVertical aria-hidden="true"/></button>
    <span className="header-setup-name" data-hidden={!visible}><HeaderNavLabel section={id} showIcon={icons}>{label}</HeaderNavLabel></span>
    <Switch aria-label={t("Show {value0}",{value0:label})} isSelected={visible} onChange={visible=>onChange({visible})}>
      <Switch.Content><Switch.Control><Switch.Thumb/></Switch.Control></Switch.Content>
    </Switch>
    <Checkbox aria-label={t("Put {value0} in the menu",{value0:label})} variant="secondary"
      isSelected={inMenu} isDisabled={!visible} onChange={inMenu=>onChange({inMenu})}>
      <Checkbox.Content><Checkbox.Control><Checkbox.Indicator/></Checkbox.Control></Checkbox.Content>
    </Checkbox>
  </li>;
}

function HeaderSettings() {
  const header=useNavigationLayout(s=>s.header),updateHeader=useNavigationLayout(s=>s.updateHeader);
  const [open,setOpen]=useState(false);
  const panelId=useId();
  const list=useRef<HTMLOListElement>(null);
  const sensors=useSensors(useSensor(PointerSensor,{activationConstraint:{distance:6}}),
    useSensor(KeyboardSensor,{coordinateGetter:sortableKeyboardCoordinates,scrollBehavior:'auto'}));
  const ids=header.items.map(item=>item.id);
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
        <DndContext sensors={sensors} collisionDetection={args=>{
          const point=args.pointerCoordinates,bounds=list.current?.getBoundingClientRect();
          return point&&bounds&&(point.x<bounds.left||point.x>bounds.right||point.y<bounds.top||point.y>bounds.bottom)?[]:closestCenter(args);
        }} accessibility={{screenReaderInstructions:{draggable:t("Press Space or Enter to pick up an item. Use arrow keys to move it, Space or Enter to drop, or Escape to cancel.")},announcements:{
          onDragStart:({active})=>t("Picked up {value0}.",{value0:t(HEADER_ITEM_LABELS[active.id as HeaderItem['id']])}),
          onDragOver:({over})=>over?t("Position {value0} of {value1}.",{value0:ids.indexOf(over.id as HeaderItem['id'])+1,value1:ids.length}):undefined,
          onDragEnd:({over})=>over?t("Dropped at position {value0}.",{value0:ids.indexOf(over.id as HeaderItem['id'])+1}):t("Reordering cancelled."),
          onDragCancel:()=>t("Reordering cancelled.")
        }}} onDragEnd={({active,over})=>{
          if (over&&active.id!==over.id) updateHeader(current=>({...current,items:moveHeaderItem(current.items,String(active.id),String(over.id))}));
        }}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <ol ref={list} className="header-setup-items" aria-label={t("Header items")}>
              {header.items.map(item=><HeaderSettingsRow key={item.id} item={item} icons={header.icons}
                onChange={patch=>updateHeader(current=>({...current,items:current.items.map(row=>row.id===item.id?{...row,...patch}:row)}))}/>)}
            </ol>
          </SortableContext>
        </DndContext>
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
