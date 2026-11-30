import { gzipSync, strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { amountText, minutesOf, readExport, servingsOf, UnknownExport } from './import-apps';

const json = (value: unknown) => strToU8(JSON.stringify(value));
const PHOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

describe('numbers in other apps', () => {
  it('writes amounts as they are typed', () => {
    expect([1.5, 0.25, 1 / 3, 2, 0.1, 2.999].map(amountText)).toEqual(['1 1/2', '1/4', '1/3', '2', '0.1', '3']);
    expect(amountText(0)).toBe('');
  });

  it('reads times and portions', () => {
    expect(['PT1H30M', 'P0DT0H30M', 'PT0H15M0S', '1 hr 30 mins', '2 Hours 30 Minutes', '1 Std. 20 Min.', '45', '', 'bald', 20].map(minutesOf)).toEqual([
      90, 30, 15, 90, 150, 80, 45, null, null, 20,
    ]);
    expect(['4', '4 Portionen', 'Makes 12', 2, '', 0].map(servingsOf)).toEqual([4, 4, 12, 2, null, null]);
  });
});

describe('exports of other apps', () => {
  it('Paprika: gzipped recipes in a zip, the photo inside', () => {
    const recipe = {
      name: 'Zucchinipuffer',
      servings: '4 Portionen',
      prep_time: '15 mins',
      cook_time: '',
      source: 'Kochseite',
      source_url: 'https://example.org/zucchini',
      categories: ['Vegetarisch', 'Snacks'],
      ingredients: '400 g Zucchini\n\n2 Eier',
      directions: '1. Raffeln.\n2. Ausbacken.',
      notes: 'Mit Joghurt.',
      photo_data: btoa(String.fromCharCode(...PHOTO)),
    };
    const file = zipSync({
      'Zucchinipuffer.paprikarecipe': gzipSync(json(recipe)),
      'Leer.paprikarecipe': gzipSync(json({ name: '' })),
      'Kaputt.paprikarecipe': strToU8('nicht gzip'),
      '__MACOSX/._Zucchinipuffer.paprikarecipe': strToU8('x'),
    });
    const found = readExport(file);
    expect(found.format).toBe('paprika');
    expect(found.unreadable).toBe(2);
    const [{ recipe: read, photo }] = found.recipes;
    expect(read).toMatchObject({
      title: 'Zucchinipuffer',
      servings: 4,
      prep_minutes: 15,
      cook_minutes: null,
      source_url: 'https://example.org/zucchini',
      source_name: 'Kochseite',
      tags: ['Vegetarisch', 'Snacks'],
      ingredients: [{ text: '400 g Zucchini', section: null }, { text: '2 Eier', section: null }],
      steps: ['Raffeln.', 'Ausbacken.'],
      notes: 'Mit Joghurt.',
    });
    expect(photo?.size).toBe(PHOTO.length);
    // One recipe on its own
    expect(readExport(gzipSync(json(recipe))).recipes[0].recipe.title).toBe('Zucchinipuffer');
  });

  it('Nextcloud Cookbook: a folder per recipe with schema.org and full.jpg', () => {
    const recipe = {
      '@context': 'http://schema.org',
      '@type': 'Recipe',
      name: 'Linsensuppe',
      recipeYield: 4,
      prepTime: 'PT0H10M',
      cookTime: 'PT0H35M',
      keywords: 'vegan,Suppe',
      recipeCategory: 'Hauptspeise',
      url: 'https://example.org/linsen',
      recipeIngredient: ['250 g rote Linsen', '1 l Brühe'],
      recipeInstructions: [{ '@type': 'HowToSection', name: 'Vorbereiten', itemListElement: [{ '@type': 'HowToStep', text: 'Waschen.' }] }, 'Kochen.'],
    };
    const found = readExport(zipSync({ 'Rezepte/Linsensuppe/recipe.json': json(recipe), 'Rezepte/Linsensuppe/full.jpg': PHOTO, 'Rezepte/Linsensuppe/thumb.jpg': new Uint8Array([1]) }));
    expect(found.format).toBe('nextcloud');
    const [{ recipe: read, photo }] = found.recipes;
    expect(read).toMatchObject({
      title: 'Linsensuppe', servings: 4, prep_minutes: 10, cook_minutes: 35, source_url: 'https://example.org/linsen',
      tags: ['Hauptspeise', 'vegan', 'Suppe'], steps: ['Vorbereiten\nWaschen.', 'Kochen.'],
    });
    expect(photo?.size).toBe(PHOTO.length);
  });

  it('Mealie: recipes/<slug>/<slug>.json with structured lines and sections', () => {
    const recipe = {
      name: 'Pizzateig',
      recipe_servings: 2,
      recipe_yield: '2 Pizzen',
      prep_time: '20 Minutes',
      perform_time: '1 Hour',
      org_url: 'https://example.org/pizza',
      tags: [{ name: 'Italienisch' }],
      recipe_category: [{ name: 'Hauptspeise' }],
      recipe_ingredient: [
        { title: 'Teig', quantity: 500, unit: { name: 'g' }, food: { name: 'Mehl' }, note: 'Tipo 00' },
        { quantity: 0.5, unit: { name: 'Würfel' }, food: { name: 'Hefe' }, note: '' },
        { title: 'Belag', quantity: 1, unit: null, food: null, note: 'Tomaten nach Geschmack', disable_amount: true },
      ],
      recipe_instructions: [{ title: '', text: 'Kneten.' }, { title: 'Backen', text: '10 Minuten.' }],
      notes: [{ title: 'Tipp', text: 'Über Nacht gehen lassen.' }],
    };
    const found = readExport(zipSync({
      'recipes/pizzateig/pizzateig.json': json(recipe),
      'recipes/pizzateig/images/original.webp': PHOTO,
      'recipes/pizzateig/images/min-original.webp': new Uint8Array([1]),
    }));
    expect(found.format).toBe('mealie');
    const [{ recipe: read, photo }] = found.recipes;
    expect(read).toMatchObject({
      title: 'Pizzateig', servings: 2, prep_minutes: 20, cook_minutes: 60, tags: ['Hauptspeise', 'Italienisch'],
      ingredients: [
        { text: '500 g Mehl, Tipo 00', section: 'Teig' },
        { text: '1/2 Würfel Hefe', section: 'Teig' },
        { text: 'Tomaten nach Geschmack', section: 'Belag' },
      ],
      steps: ['Kneten.', 'Backen\n10 Minuten.'],
      notes: 'Tipp\nÜber Nacht gehen lassen.',
    });
    expect(photo?.type).toBe('image/webp');
  });

  it('Tandoor: a zip of zips with recipe.json and image', () => {
    const recipe = {
      name: 'Chili',
      servings: 6,
      working_time: 20,
      waiting_time: 90,
      keywords: [{ name: 'Scharf' }],
      steps: [
        {
          name: '',
          instruction: 'Anbraten.',
          ingredients: [
            { food: { name: 'Gewürze' }, unit: null, amount: 0, note: '', is_header: true, no_amount: true },
            { food: { name: 'Chili' }, unit: { name: 'EL' }, amount: 1.5, note: 'gemahlen', is_header: false, no_amount: false },
            { food: { name: 'Salz' }, unit: { name: 'Prise' }, amount: 0, note: '', is_header: false, no_amount: true },
          ],
        },
      ],
    };
    const one = zipSync({ 'recipe.json': json(recipe), 'image.jpeg': PHOTO });
    const found = readExport(zipSync({ '1.zip': one, '2.zip': strToU8('kaputt') }));
    expect(found.format).toBe('tandoor');
    expect(found.unreadable).toBe(1);
    expect(found.recipes[0].recipe).toMatchObject({
      title: 'Chili', servings: 6, prep_minutes: 20, cook_minutes: 90, tags: ['Scharf'],
      ingredients: [{ text: '1 1/2 EL Chili, gemahlen', section: 'Gewürze' }, { text: 'Salz', section: 'Gewürze' }],
      steps: ['Anbraten.'],
    });
    expect(found.recipes[0].photo?.size).toBe(PHOTO.length);
  });

  it('cuts what is too long and refuses what it does not know', () => {
    const long = { name: 'x'.repeat(200), ingredients: Array.from({ length: 210 }, (_, i) => `${i} g Mehl`).join('\n'), source_url: 'ftp://nope' };
    const [item] = readExport(gzipSync(json(long))).recipes;
    expect(item.recipe.title).toHaveLength(160);
    expect(item.recipe.ingredients).toHaveLength(200);
    expect(item.recipe.source_url).toBeNull();
    expect(item.shortened).toBe(true);
    expect(() => readExport(zipSync({ 'notes.txt': strToU8('hallo') }))).toThrow(UnknownExport);
    expect(() => readExport(strToU8('hallo'))).toThrow(UnknownExport);
  });
});
