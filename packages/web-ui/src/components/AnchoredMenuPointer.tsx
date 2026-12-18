import { Popover } from '@heroui/react';
import './AnchoredMenuPointer.css';

export function AnchoredMenuPointer() {
  return <Popover.Arrow className="anchored-menu-pointer">
    <span aria-hidden="true"/>
  </Popover.Arrow>;
}
