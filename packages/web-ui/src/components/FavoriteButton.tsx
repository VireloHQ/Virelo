import { useFavorite } from '@edition/hooks/useFavorite';
import type { MediaItem } from '@edition/types';
import { FavoriteControl } from './FavoriteControl';

export function FavoriteButton({ item, iconOnly = false, short = false }: {
  item: MediaItem; iconOnly?: boolean; short?: boolean;
}) {
  const { favorite, pending, error, toggle } = useFavorite(item);
  return <FavoriteControl id={item.id} favorite={favorite} pending={pending} error={error} toggle={toggle} iconOnly={iconOnly} short={short}/>;
}
