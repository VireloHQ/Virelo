import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { NativeRect } from '../utils/native-playback';
import './native-video-surface.css';

type Place = (rect: NativeRect, cutouts: NativeRect[], cursorHidden: boolean) => void;
const hidden: NativeRect = { x: 0, y: 0, width: 0, height: 0, radius: 0 };
const blocking = '.splash-screen, .virelo-confirm-backdrop, [aria-modal="true"], dialog[open]';
const overlays = [
  '.topbar', '.mobile-nav', '.activity-disclosure-compact', '.header-saved-popover', '.profile-popover',
  '.context-popover', '.player-action-menu-panel', '.context-playlist-panel', '.playback-settings-menu',
  '.player-volume-popover', '.virelo-control-tooltip', '.picker-menu', '.favorite-error', '.short-info > *'
].join(',');
const controls = [
  '.player-controls:not(.short-player-controls)', '.player-caption', '.short-progress', '.short-actions',
  '.miniplayer-controls > button', '.miniplayer-timeline', '.miniplayer-timeline .player-time'
].join(',');

function physicalRect(element: HTMLElement, scale: number): NativeRect {
  const box = element.getBoundingClientRect();
  const x = Math.round(box.left * scale);
  const y = Math.round(box.top * scale);
  const radius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
  return {
    x, y, width: Math.round(box.right * scale) - x, height: Math.round(box.bottom * scale) - y,
    radius: Math.round(radius * scale)
  };
}

// The native drawable sits above the WebView. Carve out the interactive DOM
// controls and floating menus in player-relative physical pixels.
export function useNativeVideoSurface(
  containerRef: RefObject<HTMLDivElement | null>, stageRef: RefObject<HTMLDivElement | null>,
  place: Place, active: boolean, controlsVisible: boolean, minimized: boolean
) {
  const latest = useRef({ place, controlsVisible, minimized });
  const refresh = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    latest.current = { place, controlsVisible, minimized };
    refresh.current();
  }, [place, controlsVisible, minimized]);

  useLayoutEffect(() => {
    const player = containerRef.current;
    const stage = stageRef.current;
    if (!active || !player || !stage) return;
    const dock = player.closest<HTMLElement>('.playback-dock');
    let frame = 0;
    let previous = '';
    let disposed = false;
    const publish = (rect: NativeRect, cutouts: NativeRect[] = [], cursorHidden = false) => {
      const key = JSON.stringify([rect, cutouts, cursorHidden]);
      if (key === previous) return;
      previous = key;
      latest.current.place(rect, cutouts, cursorHidden);
    };
    const schedule = () => {
      if (!disposed && !frame) frame = requestAnimationFrame(measure);
    };
    const visibility = () => document.hidden ? publish(hidden) : schedule();
    const measure = () => {
      frame = 0;
      if (disposed) return;
      const fullscreen = document.fullscreenElement;
      if (document.hidden || !stage.isConnected || (fullscreen && !fullscreen.contains(player)) ||
          Array.from(document.querySelectorAll(blocking)).some(node => node.getClientRects().length) ||
          player.querySelector('.player-status') ||
          getComputedStyle(stage).visibility !== 'visible') {
        publish(hidden);
        return;
      }
      // Docking, snapping and restoring are transform animations, which don't
      // trigger ResizeObserver. Stop sampling as soon as the movement finishes.
      if ([player, dock].some(node => node?.getAnimations().some(a => a.playState === 'running'))) schedule();
      const { controlsVisible, minimized } = latest.current;
      const scale = window.devicePixelRatio;
      const rect = physicalRect(stage, scale);
      // Send the full rectangle when partially visible. The native window
      // clips at the viewport without rescaling the video as the page scrolls.
      if (rect.width < 2 || rect.height < 2 || rect.x + rect.width <= 0 || rect.y + rect.height <= 0 ||
          rect.x >= Math.round(innerWidth * scale) || rect.y >= Math.round(innerHeight * scale)) {
        publish(hidden);
        return;
      }
      if (minimized && dock) rect.radius = physicalRect(dock, scale).radius;
      const cutouts: NativeRect[] = [];
      const expose = (element: HTMLElement) => {
        if (element.hidden || (fullscreen && !fullscreen.contains(element)) ||
            getComputedStyle(element).visibility !== 'visible') return;
        const box = physicalRect(element, scale);
        box.x -= rect.x;
        box.y -= rect.y;
        if (box.width && box.height && box.x < rect.width && box.y < rect.height &&
            box.x + box.width > 0 && box.y + box.height > 0) cutouts.push(box);
      };
      for (const element of player.querySelectorAll<HTMLElement>(controls)) {
        if (!controlsVisible && element.matches('.player-controls, .miniplayer-controls > button, .player-time')) continue;
        // On narrow screens the controls container covers the entire picture.
        // Expose only the three groups of buttons and the timeline in that layout.
        const toolbar = element.querySelector('.player-toolbar');
        if (toolbar && getComputedStyle(toolbar).display === 'contents') {
          element.querySelectorAll<HTMLElement>('.player-timeline,.player-transport,.player-tools,.player-queue-position').forEach(expose);
          continue;
        }
        expose(element);
      }
      document.querySelectorAll<HTMLElement>(overlays).forEach(expose);
      publish(rect, cutouts, !controlsVisible && !minimized && fullscreen === player);
    };

    const resize = new ResizeObserver(schedule);
    resize.observe(stage);
    resize.observe(player);
    const mutations = new MutationObserver(records => {
      if (records.some(record => {
        if (record.type === 'childList') {
          return [...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element);
        }
        const node = record.target;
        return node instanceof Element && (node.contains(stage) || node.matches(overlays + ',' + controls + ',' + blocking + ',.player-toolbar'));
      })) schedule();
    });
    mutations.observe(document.body, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ['hidden', 'class', 'style', 'open', 'data-corner', 'data-minimized', 'data-navigation', 'data-controller-style', 'data-stacked']
    });
    refresh.current = schedule;
    window.addEventListener('resize', schedule);
    document.addEventListener('scroll', schedule, true);
    document.addEventListener('fullscreenchange', schedule);
    document.addEventListener('visibilitychange', visibility);
    schedule();
    return () => {
      disposed = true;
      refresh.current = () => {};
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
      window.removeEventListener('resize', schedule);
      document.removeEventListener('scroll', schedule, true);
      document.removeEventListener('fullscreenchange', schedule);
      document.removeEventListener('visibilitychange', visibility);
      publish(hidden);
    };
  }, [active, containerRef, stageRef]);
}
