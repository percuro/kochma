/**
 * Light or dark on this device, whatever the system says. The theme switches with
 * prefers-color-scheme; a choice here rewrites those media rules in the loaded style sheets
 * (a condition that is always or never true), so the theme keeps a single dark block.
 */
export type Appearance = 'auto' | 'light' | 'dark';

const KEY = 'appearance';
const SCHEME = /\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)/g;
const ALWAYS = '(min-width: 0px)';
const NEVER = '(max-width: -1px)';
const original = new WeakMap<object, string>();
let applied: Appearance = 'auto';

export function storedAppearance(): Appearance {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : 'auto';
  } catch {
    return 'auto';
  }
}

export function setAppearance(value: Appearance): void {
  try {
    if (value === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, value);
  } catch {
    // private mode: for this visit only
  }
  applyAppearance(value);
}

/** The media text of a rule for this choice; exported for the test. */
export function mediaFor(text: string, value: Appearance): string {
  if (value === 'auto') return text;
  return text.replace(SCHEME, (_, scheme: string) => (scheme === value ? ALWAYS : NEVER));
}

function rewrite(rules: CSSRuleList, value: Appearance): void {
  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSMediaRule) {
      const text = original.get(rule) ?? rule.media.mediaText;
      if (text.includes('prefers-color-scheme')) {
        original.set(rule, text);
        rule.media.mediaText = mediaFor(text, value);
      }
    }
    if ('cssRules' in rule && rule.cssRules) rewrite(rule.cssRules as CSSRuleList, value);
  }
}

export function applyAppearance(value: Appearance = storedAppearance()): void {
  applied = value;
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      rewrite(sheet.cssRules, value);
    } catch {
      // a style sheet of another origin: not ours
    }
  }
  document.documentElement.style.colorScheme = value === 'auto' ? '' : value;
  for (const meta of Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"][media]'))) {
    const text = original.get(meta) ?? meta.media;
    original.set(meta, text);
    meta.media = mediaFor(text, value);
  }
}

/** At start: once now, and again for every style sheet that is still loading or comes with a page opened later. */
export function startAppearance(): void {
  if (storedAppearance() !== 'auto') applyAppearance();
  const follow = (link: HTMLLinkElement) => {
    if (link.sheet) return;
    link.addEventListener('load', () => { if (applied !== 'auto') applyAppearance(applied); }, { once: true });
  };
  document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]').forEach(follow);
  new MutationObserver((changes) => {
    for (const node of changes.flatMap((change) => Array.from(change.addedNodes))) {
      if (node instanceof HTMLLinkElement && node.rel === 'stylesheet') follow(node);
    }
  }).observe(document.head, { childList: true });
}
