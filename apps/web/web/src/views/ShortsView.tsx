import { useNavigate } from '@tanstack/react-router';
import { ShortsFeed, type ShortsClipProps } from '@virelo/web-ui/components/ShortsFeed.tsx';
import { useLocalMediaUrl } from '../hooks/useLocalMediaUrl';
import { Player } from '../components/Player';
import type { MediaItem } from '../types';

export function ShortsView() {
  return <ShortsFeed base="/app" Clip={ShortsClip}/>;
}

function ShortsClip({ item, active, resumeFromHistory, onSkip, pipOn, onPip, feed }: ShortsClipProps) {
  const navigate = useNavigate();
  if (!active) return <ShortsPreview item={item} />;
  return <Player item={item} autoPlay resumeFromHistory={resumeFromHistory} repeatMode="one" shorts={{
    onNext: onSkip, pipOn, onPipChange: onPip, feed,
    onDetails: () => void navigate({ to: '/app/title/$mediaId', params: { mediaId: String(item.id) } })
  }} />;
}

function ShortsPreview({ item }: { item: MediaItem }) {
  const source = useLocalMediaUrl(item.id);
  return <div className="short-frame" aria-hidden="true">
    <video className="short-video" src={source.url || undefined} preload="metadata" muted playsInline tabIndex={-1} />
  </div>;
}
