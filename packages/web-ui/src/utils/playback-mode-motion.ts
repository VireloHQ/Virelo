import { cssTimeToMilliseconds } from './motion-time';

export function cancelPlaybackModeMotion(node: HTMLElement) {
  node.getAnimations?.().find(animation => animation.id === 'virelo-playback-mode')?.cancel();
}

export function canAnimatePlaybackMode(node: HTMLElement) {
  return node.isConnected && typeof node.animate==='function'
    && !node.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function animatePlaybackMode(node: HTMLElement, frames: Keyframe[], hold = false) {
  cancelPlaybackModeMotion(node);
  if (!canAnimatePlaybackMode(node)) return;
  const tokens = node.ownerDocument.defaultView?.getComputedStyle(node);
  const animation = node.animate(frames,{
    duration: cssTimeToMilliseconds(tokens?.getPropertyValue('--dur-player-mode') ?? '') || 360,
    easing: tokens?.getPropertyValue('--ease-in-out-soft').trim() || 'cubic-bezier(.37,0,.63,1)',
    fill:hold?'forwards':'none',
  });
  animation.id = 'virelo-playback-mode';
  return animation;
}

export function playbackBounds(node: HTMLElement) {
  const inner=node.getBoundingClientRect();
  const frame=node.ownerDocument.defaultView?.frameElement;
  if (!frame) return inner;
  const outer=frame.getBoundingClientRect();
  const sx=outer.width/(frame.clientWidth||outer.width||1), sy=outer.height/(frame.clientHeight||outer.height||1);
  return new DOMRect(outer.left+inner.left*sx,outer.top+inner.top*sy,inner.width*sx,inner.height*sy);
}

export const playbackClip=(outer: DOMRect, inner: DOMRect, radius=0)=>
  `inset(${inner.top-outer.top}px ${outer.right-inner.right}px ${outer.bottom-inner.bottom}px ${inner.left-outer.left}px round ${radius}px)`;

export function movePlaybackFrame(node: HTMLElement, from: DOMRect, part?: HTMLElement) {
  cancelPlaybackModeMotion(node);
  const outer=playbackBounds(node), to=part?playbackBounds(part):outer;
  if (!from.width||!from.height||!to.width||!to.height) return;
  const sx=from.width/to.width, sy=from.height/to.height;
  const dx=from.left-outer.left-(to.left-outer.left)*sx, dy=from.top-outer.top-(to.top-outer.top)*sy;
  if (Math.max(Math.abs(from.left-to.left),Math.abs(from.top-to.top),Math.abs(from.width-to.width),Math.abs(from.height-to.height))<1) return;
  const start={transform:`translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`,transformOrigin:'0 0'};
  const end={transform:'none',transformOrigin:'0 0'};
  // Restore the picture across the iframe boundary without dragging the guide with it.
  if (part) {
    const clipPath=playbackClip(outer,to);
    animatePlaybackMode(node,[{...start,clipPath},{...end,clipPath,offset:.85},{...end,clipPath:playbackClip(outer,outer)}]);
  } else animatePlaybackMode(node,[start,end]);
}
