import { t } from '@edition/i18n';
import { Switch } from '@heroui/react';
import { DotsSixVertical } from '@phosphor-icons/react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useRef, type ReactNode } from 'react';
import './NavigationLayoutSetting.css';

type NavigationItem = {
  id: string;
  label: string;
  visible: boolean;
  content: ReactNode;
  extra?: ReactNode;
};

function NavigationOrderRow({ item, onShow }: { item: NavigationItem; onShow: (visible: boolean) => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.id });
  return (
    <li ref={setNodeRef} className="header-setup-item" data-header-item={item.id} data-dragging={isDragging}
      style={{ transform: transform ? CSS.Translate.toString({ ...transform, x: 0 }) : undefined, transition }}>
      <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} className="header-setup-grip"
        aria-label={t('Reorder {value0}', { value0: item.label })} title={t('Drag to reorder')}>
        <DotsSixVertical aria-hidden="true" />
      </button>
      <span className="header-setup-name" data-hidden={!item.visible}>{item.content}</span>
      <Switch aria-label={t('Show {value0}', { value0: item.label })} isSelected={item.visible} onChange={onShow}>
        <Switch.Content><Switch.Control><Switch.Thumb /></Switch.Control></Switch.Content>
      </Switch>
      {item.extra}
    </li>
  );
}

export function NavigationOrderList({ label, items, onMove, onShow }: {
  label: string;
  items: readonly NavigationItem[];
  onMove: (from: string, to: string) => void;
  onShow: (id: string, visible: boolean) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, scrollBehavior: 'auto' })
  );
  const ids = items.map(item => item.id);
  return (
    <DndContext sensors={sensors} collisionDetection={args => {
      const point = args.pointerCoordinates;
      const bounds = list.current?.getBoundingClientRect();
      return point && bounds && (point.x < bounds.left || point.x > bounds.right ||
        point.y < bounds.top || point.y > bounds.bottom) ? [] : closestCenter(args);
    }} accessibility={{
      screenReaderInstructions: {
        draggable: t('Press Space or Enter to pick up an item. Use arrow keys to move it, Space or Enter to drop, or Escape to cancel.')
      },
      announcements: {
        onDragStart: ({ active }) => t('Picked up {value0}.', { value0: items.find(item => item.id === active.id)?.label ?? '' }),
        onDragOver: ({ over }) => over ? t('Position {value0} of {value1}.', {
          value0: ids.indexOf(String(over.id)) + 1, value1: ids.length
        }) : undefined,
        onDragEnd: ({ over }) => over ? t('Dropped at position {value0}.', {
          value0: ids.indexOf(String(over.id)) + 1
        }) : t('Reordering cancelled.'),
        onDragCancel: () => t('Reordering cancelled.')
      }
    }} onDragEnd={({ active, over }) => {
      if (over && active.id !== over.id) onMove(String(active.id), String(over.id));
    }}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ol ref={list} className="header-setup-items" aria-label={label}>
          {items.map(item => (
            <NavigationOrderRow key={item.id} item={item} onShow={visible => onShow(item.id, visible)} />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}
