import { useState } from 'react';
import './DetailThumbnail.css';

export function DetailThumbnail({ src, width, height }: { src: string | null; width: number | null; height: number | null }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  const portrait = Boolean(width && height && height > width);
  return <div className="detail-thumbnail" data-portrait={portrait || undefined}>
    <img src={src} alt="" width={width || undefined} height={height || undefined} onError={() => setFailed(true)}/>
  </div>;
}
