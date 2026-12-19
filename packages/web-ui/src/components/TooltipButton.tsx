import { Tooltip } from '@heroui/react';
import { useEffect, useState, type ComponentPropsWithoutRef } from 'react';
import './TooltipButton.css';

type TooltipButtonProps = Omit<ComponentPropsWithoutRef<'button'>, 'title'> & {
  tooltip: string;
  tooltipPlacement?: 'top'|'bottom';
};

export function TooltipButton({tooltip, tooltipPlacement='top', disabled, onClick, ...props}:TooltipButtonProps) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    document.addEventListener('fullscreenchange', close);
    return () => document.removeEventListener('fullscreenchange', close);
  }, [open]);
  const fullscreen = document.fullscreenElement;
  return <Tooltip delay={480} closeDelay={160} isDisabled={disabled} isOpen={open && !disabled} onOpenChange={setOpen}>
    <Tooltip.Trigger<'button'> render={triggerProps => <button {...triggerProps}/>}
      {...props} disabled={disabled} onClick={event => {
        setOpen(false);
        onClick?.(event);
      }}/>
    <Tooltip.Content className="virelo-control-tooltip" placement={tooltipPlacement} offset={8} showArrow
      UNSTABLE_portalContainer={fullscreen instanceof HTMLElement ? fullscreen : undefined}>
      <Tooltip.Arrow>
        <svg aria-hidden="true" width="10" height="5" viewBox="0 0 10 5"><path d="M0 0 5 5 10 0"/></svg>
      </Tooltip.Arrow>
      {tooltip}
    </Tooltip.Content>
  </Tooltip>;
}
