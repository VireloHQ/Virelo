import { cssTimeToMilliseconds } from './motion-time';

export function cancelPlaybackModeMotion(node: HTMLElement) {
  node.getAnimations?.().find(animation => animation.id === 'virelo-playback-mode')?.cancel();
}

export function animatePlaybackMode(node: HTMLElement, mode: 'dock' | 'restore' | 'fullscreen') {
  cancelPlaybackModeMotion(node);
  const view = node.ownerDocument.defaultView;
  if (!node.isConnected || !view || view.matchMedia('(prefers-reduced-motion: reduce)').matches || !node.animate) return;
  const tokens = view.getComputedStyle(node);
  const transform = mode === 'dock'
    ? `translateY(${node.dataset.corner?.startsWith('top-') ? '-' : ''}12px) scale(.97)`
    : mode === 'restore' ? 'translateY(4px)' : 'scale(.98)';
  const animation = node.animate(
    [{ transform, opacity: mode === 'dock' ? .65 : .85 }, { transform: 'none', opacity: 1 }],
    {
      duration: cssTimeToMilliseconds(tokens.getPropertyValue(mode === 'dock' ? '--dur-long' : '--dur-short')) || 200,
      easing: tokens.getPropertyValue('--ease-out').trim() || 'cubic-bezier(.23,1,.32,1)',
    },
  );
  animation.id = 'virelo-playback-mode';
}
