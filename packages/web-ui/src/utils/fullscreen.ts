import { animatePlaybackMode, canAnimatePlaybackMode, playbackBounds, playbackClip } from './playback-mode-motion';
import { cssTimeToMilliseconds } from './motion-time';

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

function fitSurroundings(shade: HTMLElement, {left,top,width,height}: DOMRect) {
  Object.assign(shade.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'});
}

function coverSurroundings(container: HTMLElement, origin: WindowedFrame) {
  // Use the outer page for Live TV so the header fades with the guide.
  const page=container.ownerDocument.defaultView?.frameElement?.ownerDocument??container.ownerDocument;
  const shade=page.createElement('div');
  shade.className='fullscreen-surroundings';
  shade.setAttribute('aria-hidden','true');
  shade.style.borderRadius=origin.radius+'px';
  fitSurroundings(shade,origin.bounds);
  page.body.append(shade);
  return shade;
}

function revealSurroundings(shade: HTMLElement, container: HTMLElement) {
  if(!container.isConnected||!canAnimatePlaybackMode(shade)){shade.remove();return;}
  fitSurroundings(shade,playbackBounds(container));
  const tokens=shade.ownerDocument.defaultView?.getComputedStyle(shade);
  const fade=shade.animate([{opacity:1},{opacity:0}],{
    duration:cssTimeToMilliseconds(tokens?.getPropertyValue('--dur-short')??'')||200,
    easing:tokens?.getPropertyValue('--ease-in-out-soft').trim()||'cubic-bezier(.37,0,.63,1)',
    fill:'both',
  });
  const remove=()=>shade.remove();
  void fade.finished.then(remove,remove);
}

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
    let shade:HTMLElement|undefined;
    try {
      if(animations.length)await Promise.allSettled(animations.map(animation=>animation.finished));
      if(document.fullscreenElement) {
        if(animations.length&&origin&&document.fullscreenElement===container)shade=coverSurroundings(container,origin);
        await document.exitFullscreen();
      }
    } catch {
      // The browser may have already left fullscreen.
      shade?.remove();
      shade=undefined;
    } finally {
      exiting.delete(container);
      animations.forEach(animation=>animation.cancel());
      if(shade)revealSurroundings(shade,container);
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
