import { useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { ArrowsIn, ArrowsOut } from '@phosphor-icons/react';
import { t } from '@edition/i18n';
import { isFullscreen, toggleFullscreen } from '../utils/fullscreen';

export type FullscreenAction = { label: string; icon: ReactNode; action: () => void };

const fullscreenEvents = ['fullscreenchange', 'webkitfullscreenchange', 'webkitbeginfullscreen', 'webkitendfullscreen'];
function subscribe(notify: () => void) {
  for (const event of fullscreenEvents) document.addEventListener(event, notify, true);
  return () => { for (const event of fullscreenEvents) document.removeEventListener(event, notify, true); };
}

export function useFullscreenAction(containerRef: RefObject<HTMLElement | null>, videoRef: RefObject<HTMLVideoElement | null>): FullscreenAction {
  const fullscreen = useSyncExternalStore(subscribe, () => isFullscreen(videoRef.current));
  const Icon = fullscreen ? ArrowsIn : ArrowsOut;
  return {
    label: fullscreen ? t("Exit fullscreen") : t("Fullscreen"),
    icon: <Icon aria-hidden="true"/>,
    action: () => {
      const container = containerRef.current, video = videoRef.current;
      if (container && video) void toggleFullscreen(container, video);
    }
  };
}
