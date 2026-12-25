import { useNavigate } from '@tanstack/react-router';
import { ShortsFeed, type ShortsClipProps } from '@virelo/web-ui/components/ShortsFeed.tsx';
import { Player } from '../components/Player';

export function ShortsView() {
  return <ShortsFeed base="/app" Clip={ShortsClip}/>;
}

function ShortsClip({ item, resumeFromHistory, onSkip, pipOn, onPip, feed }: ShortsClipProps) {
  const navigate = useNavigate();
  return <Player item={item} autoPlay resumeFromHistory={resumeFromHistory} repeatMode="one" shorts={{
    onNext: onSkip, pipOn, onPipChange: onPip, feed,
    onDetails: () => void navigate({ to: '/app/title/$mediaId', params: { mediaId: String(item.id) } })
  }} />;
}
