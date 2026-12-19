import { useDeferredValue, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Input, Modal, Popover } from '@heroui/react';
import { Check, MagnifyingGlass } from '@phosphor-icons/react';
import { api } from '@edition/api';
import { t } from '@edition/i18n';
import { useCompactDialog } from '../hooks/useCompactDialog';
import { AnchoredMenuPointer, anchoredMenuOffset } from './AnchoredMenuPointer';

const PAGE_SIZE=50;
const focusSearch=(element:HTMLInputElement|null)=>element?.focus({preventScroll:true});

export function PlaylistVideoPicker({anchorRef,animate,items,capacity,dirty,pending,error,onAdd,onClose}:{
  anchorRef: RefObject<HTMLButtonElement|null>;
  animate: boolean;
  items: readonly {id:number}[];
  capacity: number;
  dirty: boolean;
  pending: boolean;
  error: Error|null;
  onAdd: (ids:number[])=>void;
  onClose: ()=>void;
}) {
  const [search,setSearch]=useState('');
  const [selected,setSelected]=useState<Set<number>>(()=>new Set());
  const term=useDeferredValue(search.trim());
  const compact=useCompactDialog();
  const [layer,setLayer]=useState<HTMLDivElement|null>(null);
  const scroll=useRef<HTMLDivElement>(null);
  const query=useInfiniteQuery({
    queryKey:['media','playlist-picker',term],initialPageParam:0,
    queryFn:({pageParam})=>api.media({search:term,sort:'title',limit:PAGE_SIZE,offset:pageParam}),
    getNextPageParam:(last,pages)=>last.length===PAGE_SIZE?pages.length*PAGE_SIZE:undefined,
  });
  const existing=new Set(items.map(item=>item.id));
  const additions=[...selected].filter(id=>!existing.has(id));
  const full=additions.length>=capacity;
  const results=query.data?.pages.flat()??[];
  const onOpenChange=(open:boolean)=>{if(!open&&!pending)onClose();};
  const title=t("Add videos");
  const portal=document.fullscreenElement??document.body;
  const body=<div className="playlist-video-picker" aria-busy={pending}>
    <label className="playlist-picker-search"><MagnifyingGlass aria-hidden="true"/><Input ref={focusSearch} aria-label={t("Search library")}
      placeholder={t("Search library")} inputMode="search" maxLength={200} value={search} disabled={pending}
      onChange={event=>{setSearch(event.target.value);if(scroll.current)scroll.current.scrollTop=0;}}/></label>
    <div className="playlist-picker-scroll" ref={scroll}>
      {query.isPending?<p role="status">{t("Loading videos")}</p>:results.length===0&&!query.isError?<p>{t(term?"No matches":"No videos found")}</p>:null}
      {results.map(item=>{
        const included=existing.has(item.id), checked=selected.has(item.id);
        return <label className="playlist-picker-option playlist-video-option" key={item.id} title={item.title}>
          <input type="checkbox" checked={included||checked} disabled={pending||included||!checked&&full} onChange={event=>{
            const next=new Set(selected);
            if(event.target.checked)next.add(item.id);else next.delete(item.id);
            setSelected(next);
          }}/>
          <span className="playlist-picker-check" aria-hidden="true"><Check weight="bold"/></span>
          <span className="playlist-picker-name">{item.title}</span>
        </label>;
      })}
      {query.isError&&<p role="alert" className="error-copy">{t("Could not load videos")}</p>}
      {(query.hasNextPage||query.isError&&results.length===0)&&<Button size="sm" variant="secondary" isPending={query.isFetching} isDisabled={pending||query.isFetching}
        onPress={()=>void (query.hasNextPage?query.fetchNextPage():query.refetch())}>{t(query.isError?"Try again":"Load more")}</Button>}
    </div>
    <footer className="playlist-picker-footer">
      {error&&<p role="alert" className="error-copy">{t(error.message)}</p>}
      {full&&<p role="status">{t("A playlist can contain up to 10,000 videos.")}</p>}
      <Button variant="secondary" isDisabled={pending} onPress={onClose}>{t("Cancel")}</Button>
      <Button isPending={pending} isDisabled={pending||!additions.length||additions.length>capacity} onPress={()=>onAdd(additions)}>
        {t(dirty?"Save changes and add videos":"Add to playlist")}
      </Button>
    </footer>
  </div>;
  return compact
    ? <Modal.Backdrop isOpen onOpenChange={onOpenChange} isDismissable={!pending} isKeyboardDismissDisabled={pending}
        className="virelo-confirm-backdrop" data-animate={animate} UNSTABLE_portalContainer={portal}>
        <Modal.Container className="virelo-confirm-container playlist-video-container" data-animate={animate} placement="center" scroll="inside">
          <Modal.Dialog id="playlist-video-picker" className="playlist-picker" aria-label={title}>{body}</Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    : createPortal(<div ref={setLayer} className="playlist-picker-viewport">
        {layer&&<Popover.Content isOpen onOpenChange={onOpenChange} isNonModal isKeyboardDismissDisabled={pending}
          triggerRef={anchorRef} placement="bottom end" offset={anchoredMenuOffset} containerPadding={12} arrowBoundaryOffset={12} maxHeight={414} boundaryElement={layer}
          shouldCloseOnInteractOutside={element=>!pending&&!anchorRef.current?.contains(element)}
          className="playlist-picker-popover playlist-video-popover" data-animate={animate} UNSTABLE_portalContainer={layer}>
          <AnchoredMenuPointer/>
          <Popover.Dialog id="playlist-video-picker" className="playlist-picker" aria-label={title}>{body}</Popover.Dialog>
        </Popover.Content>}
      </div>,portal);
}
