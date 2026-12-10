import { useState } from 'react';
import './DetailThumbnail.css';

export function DetailThumbnail({ src, portrait }: { src: string | null; portrait: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  return <div className="detail-thumbnail" data-portrait={portrait || undefined}>
    <img src={src} alt="" onError={() => setFailed(true)}/>
  </div>;
}
