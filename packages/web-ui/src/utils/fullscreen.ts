import { animatePlaybackMode, cancelPlaybackModeMotion } from './playback-mode-motion';

type WebkitDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};

type WebkitVideo = HTMLVideoElement & {
  webkitDisplayingFullscreen?: boolean;
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
};

/**
 * Toggle fullscreen across standard browsers and iPad/iPhone Safari.
 * Safari's native video fullscreen is the only reliable option on iOS/iPadOS
 * versions where element.requestFullscreen is missing or rejected.
 */
export async function toggleFullscreen(container: HTMLElement, video: HTMLVideoElement, motion = true): Promise<void> {
  const doc = document as WebkitDocument;
  const nativeVideo = video as WebkitVideo;
  // The browser fixes the fullscreen element's own transform; animate its picture instead.
  const picture = video.closest<HTMLElement>('.video-stage') ?? video;
  cancelPlaybackModeMotion(picture);

  if (document.fullscreenElement) {
    const exiting = document.fullscreenElement === container;
    try {
      await document.exitFullscreen();
      if (motion && exiting) animatePlaybackMode(picture, 'fullscreen');
    } catch {
      // The browser may have already left fullscreen.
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
      await container.requestFullscreen();
      if (motion && document.fullscreenElement === container) animatePlaybackMode(picture, 'fullscreen');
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
