import { useState } from 'react';
import { useGroupId } from '../hooks/useGroupData';
import { photoUrl, tintOf } from '../lib/recipes';
import type { Picture } from '../lib/types';

/**
 * What a product looks like in the pantry: the household's own photo, else its emoji (chosen, or
 * the one of its name), else its first letter on a colour of its own. Says nothing to a screen
 * reader: the name stands beside it. The emoji and the letter are drawn by the stylesheet
 * (`data-glyph`), so they are not part of the text of a line (copying a list, finding it by name).
 */
export function ProductPicture({ name, picture, size }: { name: string; picture?: Picture | null; size?: 'small' | 'large' }) {
  const gid = useGroupId();
  // A photo that cannot be loaded (no connection, not kept by the browser) gives way to the emoji
  const [failed, setFailed] = useState<string | null>(null);
  const photo = picture?.photo && picture.photo !== failed ? picture.photo : null;
  const kind = photo ? 'photo' : picture?.emoji ? 'emoji' : `initial tint-${tintOf(name)}`;
  return (
    <span
      className={`picture ${kind}${size ? ` ${size}` : ''}`}
      data-glyph={photo ? undefined : picture?.emoji ?? initialOf(name)}
      aria-hidden="true"
    >
      {photo && <img src={photoUrl(gid, photo, 'small')} alt="" loading="lazy" onError={() => setFailed(photo)} />}
    </span>
  );
}

/** The first letter of the name; of leftovers ("Reste: Gulasch"), the first of what they are of. */
function initialOf(name: string): string {
  const words = name.split(/[\s:]+/).filter(Boolean);
  const word = words.length > 1 && name.includes(':') ? words[1] : words[0] ?? '?';
  return Array.from(word)[0]?.toUpperCase() ?? '?';
}
