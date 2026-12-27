import { MediaEmptyState } from './MediaEmptyState';
import { t, useLocale } from '@edition/i18n';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy, verticalListSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS, getEventCoordinates } from '@dnd-kit/utilities';
import { ArrowCounterClockwise, ArrowDown, ArrowUp, CaretLeft, CaretRight, DotsThree, DotsSixVertical, List, Play, Queue as QueueIcon, Rows, Shuffle, SkipForward, X } from '@phosphor-icons/react';
import { useMediaServices } from '../media-services';
import '../player-ui.css';
import '../playback-queue.css';
import type { MediaItem } from '@edition/types';
import { RepeatControl } from './RepeatControl';
import { PlayerActionMenu, type PlayerAction } from './PlayerActionMenu';
import { useRowWheel } from '../hooks/useRowWheel';
import { useQueueLayout } from '../hooks/useQueueLayout';
import type { ContextMenuPosition } from '../utils/context-menu';
import type { RepeatMode } from '@virelo/core/playback-repeat';
import { cssTimeToMilliseconds } from '../utils/motion-time';
import { clearUpcoming, moveQueueItem, playQueueItemNext, removeQueueItem, resetQueue, toggleQueueShuffle, undoQueueEdit, type QueueState } from '@virelo/core/playback-queue';

// Native queues already have scoped thumbnail URLs. They never need to
// manufacture server paths or provide a web catalog service.
type QueueItem = MediaItem | (Pick<MediaItem,'id'|'title'|'duration'> & {
  thumbnailUrl:string | null;
  kind?:undefined;
});
interface PlaybackQueueProps {
  items: QueueItem[];
  activeIndex: number;
  repeatMode: RepeatMode;
  onRepeatChange: (mode: RepeatMode) => void;
  onSelect: (index: number) => void;
  state: QueueState;
  onEdit: (change: (current: QueueState) => QueueState) => void;
  editing?: boolean;
  headerActions?: ReactNode;
  heading?: ReactNode;
  menuActions?: PlayerAction[];
  itemMenuActions?: (id: number) => PlayerAction[];
  feedback?: ReactNode;
}
const reducedQuery = () => window.matchMedia('(prefers-reduced-motion: reduce)');
const subscribeMotion = (notify: () => void) => {
  const query = reducedQuery(); query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
};

export function PlaybackQueue({ items, activeIndex, repeatMode, onRepeatChange, onSelect, state, onEdit, editing = false, headerActions, heading, menuActions = [], itemMenuActions, feedback }: PlaybackQueueProps) {
  useLocale();
  const { layout: savedLayout, setLayout } = useQueueLayout();
  const layout = editing ? 'vertical' : savedLayout;
  const vertical = layout === 'vertical';
  const reduced = useSyncExternalStore(subscribeMotion, () => reducedQuery().matches);
  const [motion] = useState(() => {
    const style = getComputedStyle(document.documentElement);
    return { duration: cssTimeToMilliseconds(style.getPropertyValue('--dur-short')) || 200, easing: style.getPropertyValue('--ease-out').trim() || 'cubic-bezier(.23,1,.32,1)' };
  });
  const queueList = useRef<HTMLOListElement>(null);
  const scroll = useRowWheel(queueList, items.length, !vertical);
  const [edges, setEdges] = useState({ left: false, right: false });
  const [dragId, setDragId] = useState<number | null>(null);
  const [dragAnchor,setDragAnchor] = useState<{ x: number; y: number } | null>(null);
  const [keyboardDrag, setKeyboardDrag] = useState(false);
  const [menu, setMenu] = useState<{ id: number | null; position: ContextMenuPosition; trigger: HTMLElement } | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, scrollBehavior: 'auto' }));
  const currentId = items[activeIndex]?.id;
  const dragItem = items.find(item => item.id === dragId);
  const showCurrent = (instant = false) => {
    const list = queueList.current;
    const tile = list?.querySelector<HTMLElement>('[aria-current="true"]')?.closest('li');
    if (!list || !tile) return;
    const bounds = tile.getBoundingClientRect(), rail = list.getBoundingClientRect();
    if (vertical) {
      if (bounds.top < rail.top || bounds.bottom > rail.bottom)
        list.scrollBy({ top: bounds.top - rail.top - (list.clientHeight - tile.clientHeight) / 2, behavior: instant || reduced ? 'instant' : 'smooth' });
    } else if (bounds.left < rail.left || bounds.right > rail.right) {
      scroll(bounds.left - rail.left - (list.clientWidth - tile.clientWidth) / 2, instant ? 'instant' : undefined);
    }
  };
  const showCurrentRef = useRef(showCurrent); showCurrentRef.current = showCurrent;
  // Follow actual playback changes, not index changes caused by editing the queue.
  useEffect(() => { showCurrentRef.current(true); }, [currentId, layout]);
  useEffect(() => {
    const list = queueList.current; if (!list) return;
    const update = () => {
      const next = { left: list.scrollLeft > 2, right: list.scrollLeft + list.clientWidth < list.scrollWidth - 2 };
      setEdges(old => old.left === next.left && old.right === next.right ? old : next);
    };
    const observer = new ResizeObserver(update); observer.observe(list);
    list.addEventListener('scroll', update, { passive: true }); update();
    return () => { observer.disconnect(); list.removeEventListener('scroll', update); };
  }, [items.length, layout]);
  const browse = (direction: number) => scroll(direction * (queueList.current?.clientWidth ?? 300) * .85);
  const openMenu = (id: number | null, trigger: HTMLElement, position?: ContextMenuPosition, keyboard = false) => {
    const rect = trigger.getBoundingClientRect();
    setMenu({ id, trigger, position: position ?? { x: rect.right, y: rect.top + rect.height / 2, keyboard } });
  };
  const focusList = () => requestAnimationFrame(() => queueList.current?.focus({ preventScroll: true }));
  const menuIndex = items.findIndex(item => item.id === menu?.id);
  const menuItem = items[menuIndex];
  const canReset = state.shuffled || state.ids.length !== state.sourceIds.length || state.ids.some((id, index) => id !== state.sourceIds[index]);
  const actions: PlayerAction[] = menu?.id == null ? [
    ...menuActions,
    { label: t("Show now playing"), icon: <Play/>, action: () => showCurrent(Boolean(menu?.position.keyboard)) },
    { label: t("Clear upcoming"), icon: <X/>, disabled: activeIndex === items.length - 1, action: () => onEdit(clearUpcoming) },
    { label: t("Reset queue"), icon: <ArrowCounterClockwise/>, action: () => onEdit(resetQueue) }
  ] : [
    { label: t("Play now"), icon: <Play/>, disabled: menuIndex === activeIndex, action: () => onSelect(menuIndex) },
    ...(itemMenuActions?.(menuItem.id) ?? []),
    ...(!editing ? [{ label: t("Play next"), icon: <SkipForward/>, disabled: menuIndex === activeIndex || menuIndex === activeIndex + 1, action: () => onEdit(queue => playQueueItemNext(queue, menuItem.id)) } satisfies PlayerAction] : []),
    { label: t("Move earlier"), icon: <ArrowUp/>, disabled: menuIndex === 0, action: () => onEdit(queue => moveQueueItem(queue, menuItem.id, menuIndex - 1)) },
    { label: t("Move later"), icon: <ArrowDown/>, disabled: menuIndex === items.length - 1, action: () => onEdit(queue => moveQueueItem(queue, menuItem.id, menuIndex + 1)) },
    { label: editing ? 'Remove from playlist' : menuIndex === activeIndex ? (menuIndex < items.length - 1 ? 'Remove and play next' : 'Remove and play previous') : 'Remove from queue', icon: <X/>, disabled: !editing && items.length <= 1,
      action: () => { onEdit(queue => removeQueueItem(queue, menuItem.id, editing)); focusList(); } }
  ];
  return <section className="playback-queue" data-layout={layout} data-editing={editing || undefined} aria-labelledby="playback-queue-title">
    <header className="playback-queue-head">
      <div className="playback-queue-title"><QueueIcon/><div><h2 id="playback-queue-title">{heading ?? (editing ? t("Playlist videos") : t("Queue"))}</h2><span>{editing ? t('{count} videos',{count:items.length}) : t("{value0} of {value1}", { value0: activeIndex + 1, value1: items.length })}</span></div></div>
      <div className="playback-queue-nav">
        {headerActions}
        {!editing && <>
        <button type="button" aria-label={t("Shuffle queue")} aria-pressed={state.shuffled} title={state.shuffled ? t("Turn shuffle off") : t("Shuffle queue")} disabled={items.length < 2} onClick={() => onEdit(toggleQueueShuffle)}><Shuffle/></button>
        <RepeatControl mode={repeatMode} hasQueue queueOnly onChange={onRepeatChange}/>
        <button type="button" aria-label={vertical ? t("Use horizontal queue") : t("Use vertical queue")} title={vertical ? t("Horizontal queue") : t("Vertical queue")} onClick={() => setLayout(vertical ? 'horizontal' : 'vertical')}>{vertical ? <Rows/> : <List/>}</button>
        </>}
        {editing ? <button type="button" className="queue-reset-changes" disabled={!canReset} onClick={() => onEdit(resetQueue)}><ArrowCounterClockwise aria-hidden="true"/>{t("Reset changes")}</button>
          : <button type="button" aria-label={t("Queue options")} aria-haspopup="menu" aria-expanded={menu?.id === null} onClick={event => openMenu(null, event.currentTarget, undefined, event.detail === 0)}><DotsThree weight="bold"/></button>}
      </div>
    </header>
    {feedback}
    {editing && !items.length && <MediaEmptyState kind="playlists" heading="h3" title={t("No videos found")}/>}
    <DndContext sensors={sensors} collisionDetection={args => {
      const point = args.pointerCoordinates, bounds = queueList.current?.getBoundingClientRect();
      if (point && bounds && (point.x < bounds.left || point.x > bounds.right || point.y < bounds.top || point.y > bounds.bottom)) return [];
      return closestCenter(args);
    }}
      accessibility={{ screenReaderInstructions: { draggable: t('Press Space or Enter to pick up a video. Use arrow keys to move it, Space or Enter to drop, or Escape to cancel.') },
        announcements: {
          onDragStart: ({ active }) => t('Picked up {value0}.',{value0:items.find(item=>item.id===active.id)?.title??''}),
          onDragOver: ({ over }) => over ? t('Position {value0} of {value1}.',{value0:items.findIndex(item=>item.id===over.id)+1,value1:items.length}) : undefined,
          onDragEnd: ({ over }) => over ? t('Dropped at position {value0}.',{value0:items.findIndex(item=>item.id===over.id)+1}) : t('Reordering cancelled.'),
          onDragCancel: () => t('Reordering cancelled.')
        } }}
      onDragStart={({ active, activatorEvent }) => {
        const point=getEventCoordinates(activatorEvent);
        const rect=queueList.current?.querySelector<HTMLElement>('[data-queue-id="'+Number(active.id)+'"]')?.getBoundingClientRect();
        setDragAnchor(point&&rect?{x:point.x-rect.left,y:point.y-rect.top}:null);
        setMenu(null); setKeyboardDrag(activatorEvent instanceof KeyboardEvent); setDragId(Number(active.id));
      }}
      onDragCancel={() => setDragId(null)}
      onDragEnd={({ active, over }) => {
        setDragId(null);
        if (over && active.id !== over.id) onEdit(queue => moveQueueItem(queue, Number(active.id), queue.ids.indexOf(Number(over.id))));
      }}>
      <SortableContext items={items.map(item => item.id)} strategy={vertical ? verticalListSortingStrategy : horizontalListSortingStrategy}>
        <ol className="playback-queue-list" ref={queueList} tabIndex={0} aria-label={editing ? t("Videos in playlist") : t("Videos in queue")}
          onKeyDown={event => {
            if (event.target !== event.currentTarget) return;
            const list = event.currentTarget, forward = vertical ? 'ArrowDown' : 'ArrowRight', backward = vertical ? 'ArrowUp' : 'ArrowLeft';
            const distance = vertical ? list.clientHeight : list.clientWidth;
            const delta = event.key === forward || event.key === 'PageDown' ? distance * .85 :
              event.key === backward || event.key === 'PageUp' ? -distance * .85 :
              event.key === 'Home' ? -Infinity : event.key === 'End' ? Infinity : null;
            if (delta !== null) {
              event.preventDefault();
              const amount = Number.isFinite(delta) ? delta : delta > 0 ? (vertical ? list.scrollHeight : list.scrollWidth) : -(vertical ? list.scrollHeight : list.scrollWidth);
              if (vertical) list.scrollBy({ top: amount, behavior: 'instant' }); else scroll(amount, 'instant');
            }
          }}>
          {items.map((item, index) => <QueueTile key={item.id} item={item} index={index} activeIndex={activeIndex} motion={reduced || keyboardDrag ? null : motion} disabled={items.length < 2}
            onSelect={() => onSelect(index)} onMenu={(trigger, point, keyboard) => openMenu(item.id, trigger, point, keyboard)}
            menuOpen={menu?.id === item.id}/>)}
        </ol>
      </SortableContext>
      {createPortal(<DragOverlay dropAnimation={null} transition="none">
        {dragItem ? <div className="queue-drag-preview" data-layout={layout}
          style={dragAnchor?{transform:`translate(${dragAnchor.x-21}px, calc(${dragAnchor.y}px - 50%))`}:undefined}>
          <DotsSixVertical/><QueueArtwork item={dragItem}/><strong>{dragItem.title}</strong></div> : null}
      </DragOverlay>, document.body)}
    </DndContext>
    {(state.notice || state.undo?.ids.length || !vertical) ? <div className="queue-footer">
      <div className="queue-feedback"><span role="status">{editing && state.notice ? t("Unsaved playlist changes.") : state.notice ? t(state.notice) : ''}</span><button type="button" disabled={!state.undo?.ids.length} onClick={() => onEdit(undoQueueEdit)} aria-label={editing ? t("Undo playlist change") : t("Undo queue change")}>{t("Undo")}</button></div>
      {!vertical && <div className="queue-scroll-controls">
        <button type="button" onClick={() => browse(-1)} disabled={!edges.left} aria-label={t("Scroll queue left")}><CaretLeft/></button>
        <button type="button" onClick={() => browse(1)} disabled={!edges.right} aria-label={t("Scroll queue right")}><CaretRight/></button>
      </div>}
    </div> : null}
    {menu && (menu.id === null || menuItem) && <PlayerActionMenu position={menu.position} label={menuItem ? t(editing ? '{value0} actions' : '{value0} queue actions',{value0:menuItem.title}) : t("Queue options")} actions={actions} returnFocus={menu.trigger} onClose={() => setMenu(null)}/>}
  </section>;
}

function QueueTile({ item, index, activeIndex, motion, disabled, onSelect, onMenu, menuOpen }: {
  item: QueueItem; index: number; activeIndex: number; motion: { duration: number; easing: string } | null; disabled: boolean; onSelect: () => void; menuOpen: boolean;
  onMenu: (trigger: HTMLElement, position?: ContextMenuPosition, keyboard?: boolean) => void;
}) {
  useLocale();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id, disabled, transition: motion
  });
  const active = index === activeIndex;
  return <li ref={setNodeRef} className="playback-queue-tile" data-queue-id={item.id} data-dragging={isDragging || undefined}
    style={{ transform: CSS.Transform.toString(transform), transition: motion ? transition : undefined }}
    onContextMenu={event => { event.preventDefault(); onMenu(event.currentTarget.querySelector<HTMLButtonElement>('.queue-item-menu')!, { x: event.clientX, y: event.clientY, keyboard: event.clientX === 0 && event.clientY === 0 }); }}
    onKeyDown={event => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault(); event.stopPropagation();
        onMenu(event.currentTarget.querySelector<HTMLButtonElement>('.queue-item-menu')!, undefined, true);
      }
    }}>
    <button type="button" className={`playback-queue-item${active ? ' active' : ''}`} onClick={onSelect} aria-current={active ? 'true' : undefined} aria-label={t("Play {value0}", { value0: item.title })}>
      <QueueArtwork item={item} current={active}/>
      <span className="playback-queue-copy"><small>{active ? t("Now playing") : activeIndex >= 0 && index === activeIndex + 1 ? t("Up next") : t("Video {value0}", { value0: index + 1 })}</small><strong title={item.title}>{item.title}</strong><span>{queueMeta(item)}</span></span>
    </button>
    <div className="queue-item-actions">
      <button type="button" className="queue-drag-handle" ref={setActivatorNodeRef} {...attributes} {...listeners} disabled={disabled} aria-label={t("Reorder {value0}", { value0: item.title })} title={t("Drag to reorder")}><DotsSixVertical/></button>
      <span aria-hidden="true">{index + 1}</span>
      <button type="button" className="queue-item-menu" aria-label={t("Options for {value0}", { value0: item.title })} aria-haspopup="menu" aria-expanded={menuOpen}
        onClick={event => onMenu(event.currentTarget, undefined, event.detail === 0)}><DotsThree weight="bold"/></button>
    </div>
  </li>;
}
function QueueArtwork({ item, current }: { item: QueueItem; current?: boolean }) {
  return <span className="playback-queue-art">
    {(!current || 'thumbnailUrl' in item) && <span className="playback-queue-fallback"><Play weight="fill"/></span>}
    {'thumbnailUrl' in item ? item.thumbnailUrl && <QueueImage url={item.thumbnailUrl}/> : <CatalogArtwork item={item}/>}
  </span>;
}
function CatalogArtwork({item}:{item:MediaItem}) {
  const { artwork } = useMediaServices();
  return <QueueImage url={artwork(item, item.backdrop_path ? 'backdrop' : item.poster_path ? 'poster' : 'thumbnail')}/>;
}
function QueueImage({url}:{url:string}) {
  return <img key={url} src={url} alt="" loading="lazy" decoding="async" draggable={false}
    onError={event => { event.currentTarget.style.display = 'none'; }}/>;
}
function queueMeta(item: QueueItem) {
  const episode = item.kind === 'series' && item.season != null && item.episode != null ? `S${String(item.season).padStart(2, '0')} · E${String(item.episode).padStart(2, '0')}` : '';
  if (!item.duration || !Number.isFinite(item.duration)) return episode;
  const total = Math.round(item.duration), hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), seconds = total % 60;
  const duration = hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}` : `${minutes}:${String(seconds).padStart(2, '0')}`;
  return episode ? `${episode} · ${duration}` : duration;
}
