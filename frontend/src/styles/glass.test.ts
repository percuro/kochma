/*
 * The surfaces glass.css makes out of the theme: where the light of a tile stands, the head of a
 * sheet, a wash of the text colour. The shared test next to this one (tokens.test.ts) knows only the
 * roles themselves. This file is identical in every app. See docs/design-language.md.
 */
import { describe, expect, it } from 'vitest';
import theme from './theme.css?raw';
import glass from './glass.css?raw';

type Colour = [number, number, number];
const rgb = (hex: string): Colour => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Colour;
/** `over` at this share on top of `under` */
const mix = (over: Colour, under: Colour, share: number) => over.map((c, i) => c * share + under[i] * (1 - share)) as Colour;
const luminance = (colour: Colour) => {
  const [r, g, b] = colour.map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Colour, b: Colour) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const roots = (css: string) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/:root\s*\{([^}]*)\}/g)].map((block) => Object.fromEntries([...block[1].matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map((d) => [d[1], d[2].trim()])));

const [light, dark] = roots(theme);
const shares = roots(glass).map((block) => parseFloat(block['glow-share']) / 100);

describe('the panes of glass', () => {
  for (const [name, role, glow] of [['light', light, shares[0]], ['dark', { ...light, ...dark }, shares[1]]] as const) {
    it(`can be read in the ${name} scheme, also where the light stands`, () => {
      const c = (key: string) => rgb(role[key]);
      const failed: string[] = [];
      const check = (label: string, colour: Colour, on: Colour, least: number) => {
        const ratio = contrast(colour, on);
        if (ratio < least) failed.push(`${label}: ${ratio.toFixed(2)} < ${least}`);
      };
      const surfaces: Record<string, Colour> = {
        page: mix(c('sun'), c('bg'), 0.13),
        lit: mix(c('sun'), c('glass-2'), glow),
        head: mix(c('sun'), c('glass-1'), 0.3),
        wash: mix(c('text'), c('glass-1'), 0.05),
      };
      for (const [surface, colour] of Object.entries(surfaces)) {
        check(`text on ${surface}`, c('text'), colour, 4.5);
        check(`focus on ${surface}`, c('focus'), colour, 3);
        check(`mark on ${surface}`, c('mark-2'), colour, 3);
        if (surface === 'head') continue;
        check(`muted on ${surface}`, c('muted'), colour, 4.5);
        check(`words in the mark's colour on ${surface}`, c('mark-1'), colour, 4.5);
      }
      expect(failed).toEqual([]);
    });
  }
});

describe('the floating bar', () => {
  it('the bar at the top is no frame for what is fixed inside it', () => {
    // A backdrop filter on .topbar itself would pin the floating navigation to the top of the screen
    const rules = [...glass.matchAll(/^\s*\.topbar\s*\{([^}]*)\}/gm)].map((match) => match[1]);
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) expect(rule).not.toMatch(/filter|transform|contain/);
  });
});
