/**
 * The photos a recipe was read from, kept in memory from the import page to the form: there one
 * of them can become the recipe's photo. They are too large for the router's state, and they
 * are gone when the page is reloaded, which is fine: the draft is too.
 */
export interface ImportPhoto {
  key: string;
  blob: Blob;
  url: string;
}

const kept = new Map<string, ImportPhoto[]>();

/** Keep the photos of one import; returns the id to find them again. */
export function keepImportPhotos(id: string, photos: ImportPhoto[]): string {
  // Only the last import matters
  for (const [other, old] of kept) {
    if (other !== id) {
      old.forEach((photo) => URL.revokeObjectURL(photo.url));
      kept.delete(other);
    }
  }
  kept.set(id, photos);
  return id;
}

export function importPhotos(id: string | null | undefined): ImportPhoto[] {
  return (id && kept.get(id)) || [];
}

/** Bytes as base64 without going through a string of the whole file at once. */
export async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

const SOCIAL = /(^|\.)(tiktok\.com|instagram\.com|facebook\.com|fb\.watch|threads\.net|threads\.com)$/;

/** Whether an address is a post on a platform whose recipes are read from text or screenshots, not from the page. */
export function isSocialUrl(address: string): boolean {
  try {
    return SOCIAL.test(new URL(/^https?:\/\//i.test(address) ? address : `https://${address}`).hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** What another app shared: a link, a text, or a text with the link in it (how most apps share a post). */
export function sharedContent(params: URLSearchParams): { url: string; text: string } {
  const text = [params.get('title'), params.get('text')].filter(Boolean).join('\n').trim();
  const given = (params.get('url') ?? '').trim();
  const found = given || (/https?:\/\/\S+/.exec(text)?.[0] ?? '');
  // A text that is nothing but the link is no text
  return { url: found, text: text === found ? '' : text };
}
