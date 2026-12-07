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
