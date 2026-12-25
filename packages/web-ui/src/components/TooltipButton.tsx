import { Tooltip } from '@heroui/react';
import { useEffect, useState, type ComponentProps, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import './TooltipButton.css';

type TooltipButtonProps = Omit<ComponentPropsWithoutRef<'button'>, 'title'> & {
  tooltip: string;
  tooltipPlacement?: 'top'|'bottom';
};

export function ControlTooltip({ tooltip, tooltipPlacement = 'top', children, ...state }: {
  tooltip: string;
  tooltipPlacement?: 'top' | 'bottom';
  children: ReactNode;
} & Pick<ComponentProps<typeof Tooltip>, 'isOpen' | 'isDisabled' | 'onOpenChange'>) {
  const fullscreen = document.fullscreenElement;
  return <Tooltip delay={480} closeDelay={160} {...state}>
    {children}
    <Tooltip.Content className="virelo-control-tooltip" placement={tooltipPlacement} offset={8} showArrow
      UNSTABLE_portalContainer={fullscreen instanceof HTMLElement ? fullscreen : undefined}>
      <Tooltip.Arrow>
        <svg aria-hidden="true" width="10" height="5" viewBox="0 0 10 5"><path d="M0 0 5 5 10 0"/></svg>
      </Tooltip.Arrow>
      {tooltip}
    </Tooltip.Content>
  </Tooltip>;
}

export function TooltipButton({tooltip, tooltipPlacement, disabled, onClick, ...props}:TooltipButtonProps) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    document.addEventListener('fullscreenchange', close);
    return () => document.removeEventListener('fullscreenchange', close);
  }, [open]);
  return <ControlTooltip tooltip={tooltip} tooltipPlacement={tooltipPlacement} isDisabled={disabled}
    isOpen={open && !disabled} onOpenChange={setOpen}>
    <Tooltip.Trigger<'button'> render={triggerProps => <button {...triggerProps}/>}
      {...props} disabled={disabled} onClick={event => {
        setOpen(false);
        onClick?.(event);
      }}/>
  </ControlTooltip>;
}
