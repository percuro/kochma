import { describe, expect, it } from 'vitest';
import { bookmarklet, captureScript, readCapture } from './page-capture';

interface Element {
  textContent?: string;
  outerHTML: string;
}

/** A page as the script sees it: its JSON-LD blocks, its Microdata recipe and its meta tags. */
function fakeDocument(page: { blocks?: string[]; microdata?: string; meta?: string[] }) {
  const lists: Record<string, Element[]> = {
    'script[type="application/ld+json"]': (page.blocks ?? []).map((text) => ({ textContent: text, outerHTML: '' })),
    'meta[property^="og:"]': (page.meta ?? []).map((html) => ({ outerHTML: html })),
  };
  return {
    querySelectorAll: (selector: string) => lists[selector] ?? [],
    querySelector: (selector: string) =>
      selector === '[itemtype*="schema.org/Recipe"]' && page.microdata ? { outerHTML: page.microdata } : null,
  };
}

/** Runs the capture script on a page, as the shortcut does, and returns the address it opens. */
function run(page: Parameters<typeof fakeDocument>[0], url: string): string {
  let opened = '';
  const completion = (address: string) => {
    opened = address;
  };
  new Function('document', 'location', 'completion', captureScript('https://app.example', 'shortcut'))(
    fakeDocument(page),
    { href: url },
    completion,
  );
  return opened;
}

describe('taking a page over from the browser', () => {
  it('hands over the recipe blocks and og: tags, not the rest of the page', () => {
    const recipe = { '@type': 'Recipe', name: 'Kürbissuppe – scharf', recipeIngredient: ['1 Hokkaido'] };
    const opened = run(
      {
        blocks: ['{"@type":"BreadcrumbList"}', JSON.stringify(recipe)],
        meta: ['<meta property="og:image" content="https://img.example/k.jpg">'],
        microdata: '<div itemscope><p>Werbung</p></div>',
      },
      'https://kochseite.example/kuerbis#kommentare',
    );
    expect(opened.startsWith('https://app.example/share#page=')).toBe(true);
    const captured = readCapture(opened.slice('https://app.example/share'.length));
    expect(captured?.url).toBe('https://kochseite.example/kuerbis');
    expect(captured?.html).toContain('Kürbissuppe – scharf');
    expect(captured?.html).toContain('og:image');
    expect(captured?.html).not.toContain('BreadcrumbList');
    expect(captured?.html).not.toContain('Werbung');
  });

  it('takes the Microdata of a page without JSON-LD', () => {
    const opened = run({ microdata: '<div itemscope itemtype="https://schema.org/Recipe"><h1 itemprop="name">Strudel</h1></div>' }, 'https://x.example/s');
    expect(readCapture(opened.slice('https://app.example/share'.length))?.html).toContain('itemprop="name"');
  });

  it('refuses what is not a capture', () => {
    expect(readCapture('#page=nonsense')).toBeNull();
    expect(readCapture('#other')).toBeNull();
    const notWeb = btoa(JSON.stringify({ u: 'javascript:alert(1)', h: '<p>' }));
    expect(readCapture(`#page=${notWeb}`)).toBeNull();
  });

  it('makes a bookmarklet', () => {
    const link = bookmarklet('https://app.example');
    expect(link.startsWith('javascript:')).toBe(true);
    // Nothing a browser would take as the end of the address or the start of a fragment
    expect(link).not.toMatch(/[#\s"<>]/);
    expect(decodeURIComponent(link.slice('javascript:'.length))).toBe(captureScript('https://app.example', 'bookmarklet'));
  });
});
