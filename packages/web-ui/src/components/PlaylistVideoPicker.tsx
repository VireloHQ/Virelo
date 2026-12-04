import { useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Input } from '@heroui/react';
import { Check, MagnifyingGlass } from '@phosphor-icons/react';
import { api } from '@edition/api';
import { t } from '@edition/i18n';

const PAGE_SIZE=50;

export function PlaylistVideoPicker({items,capacity,dirty,pending,error,onAdd,onClose}:{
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
  const panel=useRef<HTMLElement>(null), searchInput=useRef<HTMLInputElement>(null), scroll=useRef<HTMLDivElement>(null);
  const query=useInfiniteQuery({
    queryKey:['media','playlist-picker',term],initialPageParam:0,
    queryFn:({pageParam})=>api.media({search:term,sort:'title',limit:PAGE_SIZE,offset:pageParam}),
    getNextPageParam:(last,pages)=>last.length===PAGE_SIZE?pages.length*PAGE_SIZE:undefined,
  });
  useEffect(()=>{searchInput.current?.focus({preventScroll:true});},[]);
  useLayoutEffect(()=>{panel.current?.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});},[query.isPending]);
  const existing=new Set(items.map(item=>item.id));
  const additions=[...selected].filter(id=>!existing.has(id));
  const full=additions.length>=capacity;
  const results=query.data?.pages.flat()??[];
  return <section ref={panel} id="playlist-video-picker" className="playlist-picker playlist-video-picker" aria-label={t("Add videos")} aria-busy={pending}
    onKeyDown={event=>{if(event.key==='Escape'&&!pending){event.stopPropagation();onClose();}}}>
    <label className="playlist-picker-search"><MagnifyingGlass aria-hidden="true"/><Input ref={searchInput} aria-label={t("Search library")}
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
  </section>;
}
