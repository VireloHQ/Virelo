import { useEffect, useLayoutEffect, useRef, Fragment, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CaretRight, Check } from '@phosphor-icons/react';
import { t, useLocale } from '@edition/i18n';
import { useContextMenuPlacement } from '../hooks/useContextMenuPlacement';
import { contextPlaylistPlacement, type ContextMenuPosition } from '../utils/context-menu';
import '../player-ui.css';

export type PlayerAction = { label:string; content:ReactNode } | {
  label:string; icon?:ReactNode; checked?:boolean; disabled?:boolean; controls?:string; expanded?:boolean;
  action:(anchor:HTMLElement|null,keyboard:boolean)=>void;
};

export function PlayerActionMenu({position,label,actions,returnFocus,onClose,panel}:{
  position:ContextMenuPosition; label:string; actions:PlayerAction[]; returnFocus:HTMLElement|null; onClose:()=>void;
  panel?: {id:string; label:string; content:ReactNode; pending:boolean; onClose:()=>void};
}) {
  useLocale();
  const ref=useRef<HTMLDivElement>(null);
  const panelRef=useRef<HTMLDivElement>(null);
  const lastPanel=useRef<string|undefined>(undefined);
  const currentPanel=useRef(panel);currentPanel.current=panel;
  const close=useRef(onClose);close.current=onClose;
  const placement=useContextMenuPlacement(ref,position,returnFocus,Boolean(panel));
  const expansion=contextPlaylistPlacement(placement.left,placement.width,window.innerWidth);
  const hasDisclosure=actions.some(action=>'controls' in action&&action.controls);
  const panelId=panel?.id;
  useLayoutEffect(()=>{
    const menu=ref.current;if(!menu)return;
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({preventScroll:true});
  },[position]);
  useLayoutEffect(()=>{
    if(panelId)panelRef.current?.focus({preventScroll:true});
    else if(lastPanel.current)ref.current?.querySelector<HTMLButtonElement>('button[data-menu-disclosure]')?.focus({preventScroll:true});
    lastPanel.current=panelId;
  },[panelId]);
  useEffect(()=>{
    const owns=(target:Node)=>Boolean(ref.current?.contains(target)||Array.from(ref.current?.querySelectorAll('[aria-controls]')??[]).some(button=>{
      const id=button.getAttribute('aria-controls');return id&&document.getElementById(id)?.contains(target);
    }));
    const outside=(event:PointerEvent)=>{if(!currentPanel.current?.pending&&!owns(event.target as Node))close.current();};
    const escape=(event:KeyboardEvent)=>{
      if(event.key!=='Escape'||event.isComposing||currentPanel.current?.pending||ref.current?.querySelector('[aria-haspopup="dialog"][aria-expanded="true"]'))return;
      event.preventDefault();
      if(currentPanel.current)currentPanel.current.onClose();
      else {returnFocus?.focus({preventScroll:true});close.current();}
    };
    const scrollAtOpen={x:window.scrollX,y:window.scrollY};
    const ancestorScroll=new Map<HTMLElement,{x:number;y:number}>();
    for(let element=returnFocus?.parentElement;element;element=element.parentElement)
      ancestorScroll.set(element,{x:element.scrollLeft,y:element.scrollTop});
    const viewport=(event:Event)=>{
      if(currentPanel.current?.pending)return;
      if(event.target instanceof Node&&owns(event.target))return;
      // Ignore already-queued scroll events after focus or scrollIntoView positions the trigger.
      if(event.type==='scroll'){
        if(event.target===document){if(window.scrollX===scrollAtOpen.x&&window.scrollY===scrollAtOpen.y)return;}
        else if(event.target instanceof HTMLElement){
          const previous=ancestorScroll.get(event.target);
          if(!previous||(event.target.scrollLeft===previous.x&&event.target.scrollTop===previous.y))return;
        }
      }
      close.current();
    };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',escape);
    window.addEventListener('resize',viewport);window.addEventListener('scroll',viewport,true);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);window.removeEventListener('resize',viewport);window.removeEventListener('scroll',viewport,true);};
  },[returnFocus]);
  const dismiss=()=>{returnFocus?.focus({preventScroll:true});onClose();};
  return createPortal(<div ref={ref} className="player-action-menu context-popover" data-side={placement.side} data-animate={placement.animate}
    data-panel-side={expansion.side}
    role={hasDisclosure?undefined:'menu'} aria-label={hasDisclosure?undefined:label}
    style={{...placement.style,'--action-menu-top':placement.top+'px','--action-panel-width':expansion.width+'px'} as CSSProperties}
    onClick={event=>event.stopPropagation()} onDoubleClick={event=>event.stopPropagation()}
    onPointerDown={event=>event.stopPropagation()} onContextMenu={event=>{
      if(!panelRef.current?.contains(event.target as Node))event.preventDefault();
      event.stopPropagation();
    }}
    onBlur={event=>{if(panel&&!panel.pending&&event.relatedTarget&&!event.currentTarget.contains(event.relatedTarget))onClose();}}
    onKeyDown={event=>{
      event.stopPropagation();
      if(event.nativeEvent.isComposing||panel?.pending)return;
      if(event.key==='Escape'){
        event.preventDefault();
        if(panel)panel.onClose();
        else dismiss();
        return;
      }
      if(panelRef.current?.contains(event.target as Node))return;
      const buttons=Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('.player-action-menu-content button:not(:disabled)')??[]);
      const index=buttons.indexOf(document.activeElement as HTMLButtonElement);
      if(event.key==='Tab'&&!panel){dismiss();return;}
      if(!buttons.length)return;
      const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:event.key==='ArrowDown'?(index+1)%buttons.length:event.key==='ArrowUp'?(index-1+buttons.length)%buttons.length:null;
      if(next!==null){event.preventDefault();buttons[next].focus();}
    }}>
    <div className="context-popover-content player-action-menu-content" role={hasDisclosure?'menu':undefined} aria-label={hasDisclosure?label:undefined}>
    {actions.map(option=>'content' in option?<Fragment key={option.label}>{option.content}</Fragment>:<button key={option.label} type="button" role={option.checked===undefined?'menuitem':'menuitemradio'}
      aria-checked={option.checked} aria-controls={option.expanded?option.controls:undefined} aria-expanded={option.expanded}
      data-menu-disclosure={option.controls?true:undefined} disabled={option.disabled||panel?.pending}
      onClick={event=>{if(!option.controls)dismiss();option.action(returnFocus,event.detail===0);}}
    >{option.icon}<span>{t(option.label)}</span>{option.checked&&<Check weight="bold"/>}{option.controls&&<CaretRight className="player-action-menu-caret" aria-hidden="true"/>}</button>)}
    </div>
    {panel&&<div ref={panelRef} id={panel.id} tabIndex={-1} role="group" aria-label={panel.label} className="player-action-menu-panel">{panel.content}</div>}
  </div>,document.fullscreenElement||document.body);
}
