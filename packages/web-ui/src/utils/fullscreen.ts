import { animatePlaybackMode, canAnimatePlaybackMode, playbackBounds, playbackClip } from './playback-mode-motion';

type WebkitDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};

type WebkitVideo = HTMLVideoElement & {
  webkitDisplayingFullscreen?: boolean;
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
};

type WindowedFrame = {bounds:DOMRect; radius:number};
const windowedFrames = new WeakMap<HTMLElement,WindowedFrame>();
const exiting = new WeakSet<HTMLElement>();

function fullscreenMotion(container: HTMLElement, picture: HTMLElement, origin: WindowedFrame, leaving: boolean) {
  const full=playbackBounds(container), windowed=origin.bounds;
  if(!full.width||!full.height||!windowed.width||!windowed.height) return [];
  const scale=Math.min(windowed.width/full.width,windowed.height/full.height);
  const x=windowed.left+windowed.width/2-full.left-full.width/2;
  const y=windowed.top+windowed.height/2-full.top-full.height/2;
  const transform=`translate(${x}px, ${y}px) scale(${scale})`;
  const small=playbackClip(full,windowed,origin.radius), large=playbackClip(full,full);
  // The fullscreen top layer fixes its transform; clip the frame and scale the live picture inside.
  const currentClip=getComputedStyle(container).clipPath;
  const currentTransform=getComputedStyle(picture).transform;
  const frame=animatePlaybackMode(container,leaving
    ? [{clipPath:currentClip==='none'?large:currentClip},{clipPath:small}]
    : [{clipPath:small},{clipPath:large}],leaving);
  const video=animatePlaybackMode(picture,leaving
    ? [{transform:currentTransform},{transform}]
    : [{transform},{transform:'none'}],leaving);
  const animations=[frame,video].filter(animation=>animation!==undefined);
  const stopIfExited=()=>{
    if(document.fullscreenElement!==container)animations.forEach(animation=>animation.cancel());
  };
  document.addEventListener('fullscreenchange',stopIfExited);
  void Promise.allSettled(animations.map(animation=>animation.finished))
    .then(()=>document.removeEventListener('fullscreenchange',stopIfExited));
  return animations;
}

/**
 * Toggle fullscreen across standard browsers and iPad/iPhone Safari.
 * Safari's native video fullscreen is the only reliable option on iOS/iPadOS
 * versions where element.requestFullscreen is missing or rejected.
 */
export async function toggleFullscreen(container: HTMLElement, video: HTMLVideoElement, motion = true): Promise<void> {
  const doc = document as WebkitDocument;
  const nativeVideo = video as WebkitVideo;
  const picture = video.closest<HTMLElement>('.video-stage') ?? video;

  if (document.fullscreenElement) {
    if (exiting.has(container)) return;
    exiting.add(container);
    const origin=windowedFrames.get(container);
    const animations=motion&&origin&&document.fullscreenElement===container&&canAnimatePlaybackMode(container)
      ? fullscreenMotion(container,picture,origin,true) : [];
    try {
      if(animations.length)await Promise.allSettled(animations.map(animation=>animation.finished));
      if(document.fullscreenElement)await document.exitFullscreen();
    } catch {
      // The browser may have already left fullscreen.
    } finally {
      exiting.delete(container);
      animations.forEach(animation=>animation.cancel());
    }
    return;
  }

  if (doc.webkitFullscreenElement) {
    doc.webkitExitFullscreen?.();
    return;
  }

  if (nativeVideo.webkitDisplayingFullscreen) {
    nativeVideo.webkitExitFullscreen?.();
    return;
  }

  try {
    if (typeof container.requestFullscreen === 'function') {
      const origin={bounds:playbackBounds(container),radius:parseFloat(getComputedStyle(container).borderTopLeftRadius)||0};
      await container.requestFullscreen();
      if (document.fullscreenElement === container) {
        windowedFrames.set(container,origin);
        if(motion&&canAnimatePlaybackMode(container))fullscreenMotion(container,picture,origin,false);
      }
      return;
    }
  } catch {
    // Fall through to Safari's video-only fullscreen API.
  }

  try {
    nativeVideo.webkitEnterFullscreen?.();
  } catch {
    // The browser does not expose a supported fullscreen mode.
  }
}
