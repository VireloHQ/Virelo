import { cssTimeToMilliseconds } from './motion-time';

export function cancelPlaybackModeMotion(node: HTMLElement) {
  node.getAnimations?.().find(animation => animation.id === 'virelo-playback-mode')?.cancel();
}

export function canAnimatePlaybackMode(node: HTMLElement) {
  return node.isConnected && typeof node.animate==='function'
    && !node.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function animatePlaybackMode(node: HTMLElement, frames: Keyframe[]) {
  cancelPlaybackModeMotion(node);
  if (!canAnimatePlaybackMode(node)) return;
  const tokens = node.ownerDocument.defaultView?.getComputedStyle(node);
  const animation = node.animate(frames,{
    duration: cssTimeToMilliseconds(tokens?.getPropertyValue('--dur-player-mode') ?? '') || 300,
    easing: tokens?.getPropertyValue('--ease-in-out-soft').trim() || 'cubic-bezier(.45,0,.55,1)',
  });
  animation.id = 'virelo-playback-mode';
}

export function playbackBounds(node: HTMLElement) {
  const inner=node.getBoundingClientRect();
  const frame=node.ownerDocument.defaultView?.frameElement;
  if (!frame) return inner;
  const outer=frame.getBoundingClientRect();
  const sx=outer.width/(frame.clientWidth||outer.width||1), sy=outer.height/(frame.clientHeight||outer.height||1);
  return new DOMRect(outer.left+inner.left*sx,outer.top+inner.top*sy,inner.width*sx,inner.height*sy);
}

const playbackClip=(outer: DOMRect, inner: DOMRect)=>
  `inset(${inner.top-outer.top}px ${outer.right-inner.right}px ${outer.bottom-inner.bottom}px ${inner.left-outer.left}px)`;

export function frameWithAspect(rect: DOMRect, aspect: number) {
  const width = Math.min(rect.width, rect.height * aspect);
  const height = width / aspect;
  return new DOMRect(rect.left + (rect.width - width) / 2, rect.top + (rect.height - height) / 2, width, height);
}

export function movePlaybackFrame(node: HTMLElement, from: DOMRect, part?: HTMLElement, aspect?: number) {
  cancelPlaybackModeMotion(node);
  const outer=playbackBounds(node), to=part?playbackBounds(part):outer;
  if (!from.width||!from.height||!to.width||!to.height) return;
  if (Math.max(Math.abs(from.left-to.left),Math.abs(from.top-to.top),Math.abs(from.width-to.width),Math.abs(from.height-to.height))<1) return;
  const startFrame=aspect?frameWithAspect(from,aspect):from;
  const endFrame=aspect?frameWithAspect(to,aspect):to;
  const sx=startFrame.width/endFrame.width, sy=aspect?sx:startFrame.height/endFrame.height;
  const dx=startFrame.left-outer.left-(endFrame.left-outer.left)*sx, dy=startFrame.top-outer.top-(endFrame.top-outer.top)*sy;
  const start={transform:`translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`,transformOrigin:'0 0'};
  const end={transform:'none',transformOrigin:'0 0'};
  // Restore the picture across the iframe boundary without dragging the guide with it.
  if (part) {
    const clipPath=playbackClip(outer,to);
    animatePlaybackMode(node,[{...start,clipPath},{clipPath,offset:.85},{...end,clipPath:playbackClip(outer,outer)}]);
  } else animatePlaybackMode(node,[start,end]);
}
