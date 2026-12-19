import { Popover } from '@heroui/react';
import './AnchoredMenuPointer.css';

// Reserve the tip height plus a small gap to the trigger.
export const anchoredMenuOffset = 15;

export function AnchoredMenuPointer() {
  return <Popover.Arrow className="anchored-menu-pointer">
    <svg aria-hidden="true" width="18" height="9" viewBox="0 0 18 9">
      <path d="M0 0 V.5 C3 .5 7 8 9 8 S15 .5 18 .5 V0"/>
    </svg>
  </Popover.Arrow>;
}
