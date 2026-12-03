/**
 * Taking a recipe over from a page open in the browser, for sites that refuse the server.
 *
 * A bookmarklet (computer) or a shortcut in the share sheet (iPhone) runs a short script on the
 * recipe page: it takes the parts that describe the recipe (JSON-LD blocks, else the Microdata of
 * the recipe, and the page's og: tags) and opens /share#page=<base64url of {u, h}>. The part after
 * "#" never reaches the server; the app reads it and sends it to POST /recipes/import-page, which
 * reads it like a fetched page. Nothing is fetched from the site again.
 */

export const CAPTURE_MARK = '#page=';
const MAX_CAPTURE = 1_000_000;

/** The script, for a bookmarklet (opens the app) or a shortcut (hands the address to "Open URLs"). */
export function captureScript(origin: string, mode: 'bookmarklet' | 'shortcut'): string {
  const done = mode === 'bookmarklet' ? 'location.href=a' : 'completion(a)';
  return (
    '(function(){var h="",d=document;' +
    'd.querySelectorAll(\'script[type="application/ld+json"]\').forEach(function(e){' +
    'if(/Recipe/.test(e.textContent))h+=\'<script type="application/ld+json">\'+e.textContent+"<\\/script>"});' +
    'var m=d.querySelector(\'[itemtype*="schema.org/Recipe"]\');if(!h&&m)h=m.outerHTML;' +
    'd.querySelectorAll(\'meta[property^="og:"]\').forEach(function(e){h+=e.outerHTML});' +
    'var b=new TextEncoder().encode(JSON.stringify({u:location.href.split("#")[0],h:h})),s="";' +
    'for(var i=0;i<b.length;i+=8192)s+=String.fromCharCode.apply(null,b.subarray(i,i+8192));' +
    `var a=${JSON.stringify(`${origin}/share${CAPTURE_MARK}`)}+btoa(s).replace(/\\+/g,"-").replace(/\\//g,"_").replace(/=+$/,"");` +
    `${done}})()`
  );
}

export function bookmarklet(origin: string): string {
  return `javascript:${encodeURIComponent(captureScript(origin, 'bookmarklet'))}`;
}

/** What a capture script handed over in the address, or null if the address carries none. */
export function readCapture(hash: string): { url: string; html: string } | null {
  if (!hash.startsWith(CAPTURE_MARK) || hash.length > MAX_CAPTURE * 1.4) return null;
  try {
    const base64 = hash.slice(CAPTURE_MARK.length).replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const data: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof data !== 'object' || data === null) return null;
    const { u, h } = data as { u?: unknown; h?: unknown };
    if (typeof u !== 'string' || !/^https?:\/\//.test(u) || u.length > 2000) return null;
    if (typeof h !== 'string' || !h || h.length > MAX_CAPTURE) return null;
    return { url: u, html: h };
  } catch {
    return null;
  }
}
