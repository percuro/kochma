import { describe, expect, it } from 'vitest';
import { draftOfText, readInput, writeOfDraft } from './quick-add';
import type { RecipeDraft } from './types';

const DRAFT: RecipeDraft = {
  title: '  Kürbissuppe  ',
  description: ' ',
  servings: null,
  prep_minutes: 10,
  cook_minutes: 2.5,
  source_url: 'https://example.org/suppe',
  source_name: 'Beispiel',
  tags: ['Suppe', '#herbst', 'suppe'],
  ingredients: [
    { text: '1 kg Kürbis', section: null },
    { text: '200 ml Sahne', section: 'Zum Schluss' },
  ],
  steps: ['1. Kürbis schneiden.', 'Kochen.'],
  image_url: 'https://example.org/suppe.jpg',
  warnings: [],
};

describe('readInput', () => {
  it('takes one address as a link, with or without the scheme', () => {
    expect(readInput(' https://example.org/rezept?id=1 ')).toEqual({ kind: 'url', url: 'https://example.org/rezept?id=1', social: false });
    expect(readInput('www.chefkoch.de/rezepte/1/x.html')).toEqual({ kind: 'url', url: 'https://www.chefkoch.de/rezepte/1/x.html', social: false });
    expect(readInput('https://www.tiktok.com/@a/video/1')).toMatchObject({ kind: 'url', social: true });
  });

  it('takes everything else as text and remembers a link in it', () => {
    expect(readInput('Palatschinken\n250 g Mehl\n2 Eier')).toEqual({ kind: 'text', text: 'Palatschinken\n250 g Mehl\n2 Eier', link: null });
    expect(readInput('Schau mal: https://example.org/a. Lecker')).toMatchObject({ kind: 'text', link: 'https://example.org/a' });
    // A sentence is not an address, a word with a dot neither
    expect(readInput('Mehl z.B. Type 405')).toMatchObject({ kind: 'text' });
    expect(readInput('  \n ')).toEqual({ kind: 'empty' });
  });
});

describe('writeOfDraft', () => {
  it('sends what the form would send for the unchanged draft', () => {
    expect(writeOfDraft(DRAFT)).toEqual({
      title: 'Kürbissuppe',
      description: null,
      servings: 4,
      prep_minutes: 10,
      cook_minutes: null,
      source_url: 'https://example.org/suppe',
      source_name: 'Beispiel',
      notes: null,
      prep_ahead: null,
      meals: [],
      tags: ['Suppe', 'herbst'],
      ingredients: [
        { text: '1 kg Kürbis', section: null },
        { text: '200 ml Sahne', section: 'Zum Schluss' },
      ],
      steps: ['Kürbis schneiden.', 'Kochen.'],
    });
  });

  it('keeps what an export of another app brings', () => {
    expect(writeOfDraft({ ...DRAFT, servings: 2, notes: 'Mit Kernöl', meals: ['main'] })).toMatchObject({ servings: 2, notes: 'Mit Kernöl', meals: ['main'] });
  });
});

describe('draftOfText', () => {
  it('makes the first line the title and keeps the rest', () => {
    const draft = draftOfText('# Palatschinken\n\n250 g Mehl, 2 Eier\n\nVerrühren und backen.', 'https://example.org/p');
    expect(draft).toMatchObject({ title: 'Palatschinken', steps: ['250 g Mehl, 2 Eier', 'Verrühren und backen.'], source_url: 'https://example.org/p' });
    expect(draftOfText('Nur ein Titel')).toMatchObject({ title: 'Nur ein Titel', steps: [] });
  });
});
