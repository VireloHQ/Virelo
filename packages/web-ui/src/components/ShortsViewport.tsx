import {useCallback,useEffect,useLayoutEffect,useRef,type ReactNode,type RefObject} from 'react';
import './ShortsFeed.css';

export function ShortsViewport<T extends {id:number;title:string}>({items,activeIndex,onSelect,minimized,loadMore,clip,info,navigation}:{
  items:T[];activeIndex:number;onSelect:(index:number)=>void;minimized?:boolean;
  loadMore?:()=>Promise<unknown>;navigation?:RefObject<((index:number)=>void)|null>;
  clip:(item:T,index:number,goTo:(index:number)=>void)=>ReactNode;
  info:(item:T)=>ReactNode;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const activeIndexRef = useRef(0);
  const scrollerHeight = useRef(0);
  activeIndexRef.current = activeIndex;
  const activeItem = items[activeIndex];

  const onScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (minimized || !el || el.clientHeight < 1 || scrollerHeight.current !== el.clientHeight) return;
    const index = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / el.clientHeight)));
    if (activeIndexRef.current !== index) onSelect(index);
  }, [items.length, minimized, onSelect]);

  const goTo = useCallback((index: number) => {
    const el = scrollerRef.current;
    if (minimized || !el || items.length === 0) return;
    const clamped = Math.max(0, Math.min(index, items.length - 1));
    el.scrollTo({ top: clamped * el.clientHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, [items.length,minimized]);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el || minimized) return;
    const align = () => {
      scrollerHeight.current = el.clientHeight;
      el.scrollTo({ top: activeIndexRef.current * el.clientHeight, behavior: 'instant' });
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(el);
    return () => observer.disconnect();
  }, [minimized]);

  // External queue selection can jump directly to a non-adjacent clip.
  // Leave an ongoing scroll alone while it crosses the selection threshold.
  useLayoutEffect(()=>{
    const el=scrollerRef.current;
    if(!navigation||!el||minimized||!el.clientHeight)return;
    if(Math.round(el.scrollTop/el.clientHeight)!==activeIndex)
      el.scrollTo({top:activeIndex*el.clientHeight,behavior:'instant'});
  },[navigation,minimized,activeIndex]);

  useEffect(() => {
    if (loadMore && items.length - activeIndex < 4) void loadMore();
  }, [activeIndex, items.length, loadMore]);

  useEffect(() => {
    if (minimized) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || (e.target instanceof Element && e.target.closest('input, textarea, select, button, [role="menu"], [role="dialog"]'))) return;
      if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); goTo(activeIndex + 1); }
      else if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); goTo(activeIndex - 1); }
      else if (e.key === 'Home') { e.preventDefault(); goTo(0); }
      else if (e.key === 'End') { e.preventDefault(); goTo(items.length - 1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goTo, activeIndex, items.length,minimized]);


  useLayoutEffect(()=>{
    if(!navigation)return;
    navigation.current=goTo;
    return ()=>{navigation.current=null;};
  },[navigation,goTo]);
  return <div className="shorts-view">
    <div className="shorts-scroller" ref={scrollerRef} onScroll={onScroll}>
      {items.map((item,i)=><div key={item.id} className="short-slot" data-active={i===activeIndex||undefined}>
        {i===activeIndex || !minimized && Math.abs(i-activeIndex)<=2
          ? <div className="short-stage">{i===activeIndex
            ? clip(item,i,goTo)
            : <div className="short-frame" aria-hidden="true"/>}</div>
          : <div className="short-slot-placeholder"/>}
      </div>)}
    </div>
    {!minimized&&activeItem&&<div className="short-info" aria-live="polite">
      <h2>{activeItem.title}</h2>
      {info(activeItem)}
    </div>}
  </div>;
}
