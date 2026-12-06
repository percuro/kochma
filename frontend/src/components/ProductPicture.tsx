import { useState } from 'react';
import { useGroupId } from '../hooks/useGroupData';
import { photoUrl, tintOf } from '../lib/recipes';
import type { PantryProduct } from '../lib/types';

/**
 * What a product looks like in the pantry: the household's own photo, else its emoji (chosen, or
 * the one of its name), else its first letter on a colour of its own. Says nothing to a screen
 * reader: the name stands beside it.
 */
export function ProductPicture({ product, large = false }: { product: PantryProduct; large?: boolean }) {
  const gid = useGroupId();
  const picture = product.picture;
  // A photo that cannot be loaded (no connection, not kept by the browser) gives way to the emoji
  const [failed, setFailed] = useState<string | null>(null);
  const photo = picture?.photo && picture.photo !== failed ? picture.photo : null;
  const name = product.product.name;
  const kind = photo ? 'photo' : picture?.emoji ? 'emoji' : `initial tint-${tintOf(name)}`;
  return (
    <span className={`picture ${kind}${large ? ' large' : ''}`} aria-hidden="true">
      {photo
        ? <img src={photoUrl(gid, photo, 'small')} alt="" loading="lazy" onError={() => setFailed(photo)} />
        : picture?.emoji ?? initialOf(name)}
    </span>
  );
}

/** The first letter of the name; of leftovers ("Reste: Gulasch"), the first of what they are of. */
function initialOf(name: string): string {
  const words = name.split(/[\s:]+/).filter(Boolean);
  const word = words.length > 1 && name.includes(':') ? words[1] : words[0] ?? '?';
  return Array.from(word)[0]?.toUpperCase() ?? '?';
}
