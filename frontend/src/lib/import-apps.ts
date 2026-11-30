/**
 * Recipes from the export of another recipe app, read in the browser: Paprika (.paprikarecipes),
 * Nextcloud Cookbook (its folder as a zip), Mealie (the recipe export) and Tandoor (the default
 * export). Each recipe becomes what the recipe form would send, plus its photo; nothing leaves the
 * device until the recipes are saved one by one through the usual API.
 */
import { gunzipSync, strFromU8, unzipSync, type Unzipped } from 'fflate';
import type { IngredientLine, RecipeWrite } from './types';

export type AppFormat = 'paprika' | 'nextcloud' | 'mealie' | 'tandoor';

export interface ImportedRecipe {
  recipe: RecipeWrite;
  photo: Blob | null;
  /** What did not fit and was cut or left out */
  shortened: boolean;
}

export interface ReadExport {
  format: AppFormat;
  recipes: ImportedRecipe[];
  /** Files that looked like recipes but could not be read */
  unreadable: number;
}

export class UnknownExport extends Error {}

// As the server takes them (app/schemas/kitchen.py)
const LIMITS = { title: 160, description: 2000, notes: 10_000, sourceName: 120, sourceUrl: 500, tags: 20, tag: 40, ingredients: 200, line: 300, section: 80, steps: 100, step: 5000 };

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '').replace(/\r\n?/g, '\n').trim();
const oneLine = (value: unknown): string => text(value).replace(/\s+/g, ' ');
const names = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).map((item) => oneLine(isObject(item) ? item.name : item)).filter(Boolean);
const lines = (value: unknown): string[] => text(value).split('\n').map((line) => line.trim()).filter(Boolean);

// ---------- Numbers, times, portions ----------

const FRACTIONS = [1, 2, 3, 4, 8];

/** 1.5 → "1 1/2", 0.333 → "1/3", 0.1 → "0.1": as a line is typed. */
export function amountText(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  const whole = Math.floor(value + 1e-9);
  const rest = value - whole;
  for (const d of FRACTIONS) {
    const n = Math.round(rest * d);
    if (Math.abs(rest - n / d) < 0.01) {
      if (n === 0) return String(whole);
      if (n === d) return String(whole + 1);
      return whole ? `${whole} ${n}/${d}` : `${n}/${d}`;
    }
  }
  return String(Math.round(value * 1000) / 1000);
}

/** Minutes from "PT1H30M", "P0DT0H30M", "1 hr 30 mins", "2 Hours 30 Minutes", "1 Std. 20 Min.", "45". */
export function minutesOf(value: unknown): number | null {
  if (typeof value === 'number') return value > 0 ? Math.round(value) : null;
  const raw = text(value).toLowerCase();
  if (!raw) return null;
  const iso = /^p(?:(\d+)d)?(?:t(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?)?$/.exec(raw);
  if (iso) {
    const total = Number(iso[1] ?? 0) * 1440 + Number(iso[2] ?? 0) * 60 + Number(iso[3] ?? 0) + Number(iso[4] ?? 0) / 60;
    return total > 0 ? Math.round(total) : null;
  }
  let total = 0;
  let found = false;
  for (const match of raw.matchAll(/(\d+(?:[.,]\d+)?)\s*(h|hr|hrs|hour|hours|std|stunde|stunden|m|min|mins|minute|minutes|minuten)\b\.?/g)) {
    const number = Number(match[1].replace(',', '.'));
    total += match[2].startsWith('h') || match[2].startsWith('st') ? number * 60 : number;
    found = true;
  }
  if (found) return total > 0 ? Math.round(total) : null;
  return /^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : null;
}

/** The first whole number of "4", "4 Portionen", "Makes 12", 2. */
export function servingsOf(value: unknown): number | null {
  if (typeof value === 'number') return value >= 1 ? Math.min(999, Math.round(value)) : null;
  const match = /\d+/.exec(text(value));
  const number = match ? Number(match[0]) : 0;
  return number >= 1 ? Math.min(999, number) : null;
}

// ---------- Building a recipe that the server takes ----------

interface Draft {
  title: string;
  description?: string;
  servings?: number | null;
  prep?: number | null;
  cook?: number | null;
  sourceUrl?: string;
  sourceName?: string;
  notes?: string;
  tags?: string[];
  ingredients?: IngredientLine[];
  steps?: string[];
}

function cut(value: string, max: number, shortened: { value: boolean }): string {
  if (value.length <= max) return value;
  shortened.value = true;
  return `${value.slice(0, max - 1).trimEnd()}…`;
}

function finish(draft: Draft, photo: Blob | null): ImportedRecipe | null {
  const shortened = { value: false };
  const title = cut(oneLine(draft.title), LIMITS.title, shortened);
  if (!title) return null;
  const url = oneLine(draft.sourceUrl);
  const tags = [...new Set((draft.tags ?? []).map((tag) => oneLine(tag).replace(/^#/, '')).filter((tag) => tag && tag.length <= LIMITS.tag))];
  const ingredients = (draft.ingredients ?? [])
    .map((line) => ({ text: cut(oneLine(line.text), LIMITS.line, shortened), section: line.section ? cut(oneLine(line.section), LIMITS.section, shortened) : null }))
    .filter((line) => line.text);
  // "1. Bring water to a boil": the app numbers the steps itself
  const steps = (draft.steps ?? []).map((step) => cut(text(step).replace(/^\d{1,2}[.)]\s+/, ''), LIMITS.step, shortened)).filter(Boolean);
  if (tags.length > LIMITS.tags || ingredients.length > LIMITS.ingredients || steps.length > LIMITS.steps) shortened.value = true;
  const recipe: RecipeWrite = {
    title,
    description: cut(text(draft.description), LIMITS.description, shortened) || null,
    servings: draft.servings ?? 4,
    prep_minutes: draft.prep ?? null,
    cook_minutes: draft.cook ?? null,
    source_url: /^https?:\/\/\S+$/.test(url) && url.length <= LIMITS.sourceUrl ? url : null,
    source_name: cut(oneLine(draft.sourceName), LIMITS.sourceName, shortened) || null,
    notes: cut(text(draft.notes), LIMITS.notes, shortened) || null,
    tags: tags.slice(0, LIMITS.tags),
    ingredients: ingredients.slice(0, LIMITS.ingredients),
    steps: steps.slice(0, LIMITS.steps),
  };
  return { recipe, photo, shortened: shortened.value };
}

const blobOf = (data: Uint8Array | undefined, type: string): Blob | null => (data && data.length ? new Blob([data as BlobPart], { type }) : null);

function imageType(name: string): string {
  const ext = name.toLowerCase().split('.').pop();
  return ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
}

function json(data: Uint8Array): unknown {
  return JSON.parse(strFromU8(data).replace(/^\uFEFF/, ''));
}

// ---------- Paprika ----------

function fromBase64(value: string): Uint8Array {
  const binary = atob(value.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function paprikaRecipe(data: Json): ImportedRecipe | null {
  let photo: Blob | null = null;
  if (typeof data.photo_data === 'string' && data.photo_data) {
    try {
      photo = blobOf(fromBase64(data.photo_data), 'image/jpeg');
    } catch {
      photo = null;
    }
  }
  return finish(
    {
      title: text(data.name),
      description: text(data.description),
      servings: servingsOf(data.servings),
      prep: minutesOf(data.prep_time),
      cook: minutesOf(data.cook_time),
      sourceUrl: text(data.source_url),
      sourceName: text(data.source),
      notes: text(data.notes),
      tags: names(data.categories),
      ingredients: lines(data.ingredients).map((line) => ({ text: line, section: null })),
      steps: text(data.directions).split(/\n+/).map((step) => step.trim()).filter(Boolean),
    },
    photo,
  );
}

// ---------- Nextcloud Cookbook (schema.org) ----------

function schemaSteps(value: unknown, section = ''): string[] {
  if (typeof value === 'string') return text(value).split(/\n+/).map((step) => step.trim()).filter(Boolean);
  if (Array.isArray(value)) return value.flatMap((item) => schemaSteps(item, section));
  if (!isObject(value)) return [];
  const type = names(value['@type']).join(' ');
  if (type.includes('HowToSection')) {
    const own = oneLine(value.name);
    const steps = schemaSteps(value.itemListElement);
    return own && steps.length ? [`${own}\n${steps[0]}`, ...steps.slice(1)] : steps;
  }
  const step = text(value.text ?? value.name);
  return step ? [step] : [];
}

export function schemaRecipe(data: Json, photo: Blob | null): ImportedRecipe | null {
  const source = data.url ?? data.mainEntityOfPage;
  const keywords = typeof data.keywords === 'string' ? data.keywords.split(',') : names(data.keywords);
  return finish(
    {
      title: text(data.name),
      description: text(data.description),
      servings: servingsOf(Array.isArray(data.recipeYield) ? data.recipeYield[0] : data.recipeYield),
      prep: minutesOf(data.prepTime),
      cook: minutesOf(data.cookTime),
      sourceUrl: text(isObject(source) ? source['@id'] : source),
      tags: [...names(data.recipeCategory), ...keywords],
      ingredients: (Array.isArray(data.recipeIngredient) ? data.recipeIngredient : lines(data.recipeIngredient)).map((line) => ({ text: text(line), section: null })),
      steps: schemaSteps(data.recipeInstructions),
    },
    photo,
  );
}

// ---------- Mealie ----------

function mealieLine(item: unknown): string {
  if (!isObject(item)) return text(item);
  const food = oneLine(isObject(item.food) ? item.food.name : '');
  const note = oneLine(item.note);
  if (food && !item.disable_amount) {
    const amount = typeof item.quantity === 'number' ? amountText(item.quantity) : '';
    const unit = oneLine(isObject(item.unit) ? item.unit.name : '');
    return [[amount, unit, food].filter(Boolean).join(' '), note].filter(Boolean).join(', ');
  }
  return oneLine(item.display) || note || oneLine(item.original_text);
}

export function mealieRecipe(data: Json, photo: Blob | null): ImportedRecipe | null {
  let section: string | null = null;
  const ingredients: IngredientLine[] = [];
  for (const item of Array.isArray(data.recipe_ingredient) ? data.recipe_ingredient : []) {
    if (isObject(item) && oneLine(item.title)) section = oneLine(item.title);
    const line = mealieLine(item);
    if (line) ingredients.push({ text: line, section });
  }
  const steps = (Array.isArray(data.recipe_instructions) ? data.recipe_instructions : []).map((step) => {
    if (!isObject(step)) return text(step);
    const title = oneLine(step.title);
    const body = text(step.text);
    return title && body ? `${title}\n${body}` : body;
  });
  const notes = (Array.isArray(data.notes) ? data.notes : [])
    .map((note) => (isObject(note) ? [oneLine(note.title), text(note.text)].filter(Boolean).join('\n') : text(note)))
    .filter(Boolean)
    .join('\n\n');
  return finish(
    {
      title: text(data.name),
      description: text(data.description),
      servings: servingsOf(data.recipe_servings) ?? servingsOf(data.recipe_yield),
      prep: minutesOf(data.prep_time),
      cook: minutesOf(data.perform_time) ?? minutesOf(data.cook_time),
      sourceUrl: text(data.org_url),
      notes,
      tags: [...names(data.recipe_category), ...names(data.tags)],
      ingredients,
      steps,
    },
    photo,
  );
}

// ---------- Tandoor ----------

export function tandoorRecipe(data: Json, photo: Blob | null): ImportedRecipe | null {
  const ingredients: IngredientLine[] = [];
  const steps: string[] = [];
  let section: string | null = null;
  for (const step of Array.isArray(data.steps) ? data.steps : []) {
    if (!isObject(step)) continue;
    const name = oneLine(step.name);
    if (name) section = name;
    for (const item of Array.isArray(step.ingredients) ? step.ingredients : []) {
      if (!isObject(item)) continue;
      const food = oneLine(isObject(item.food) ? item.food.name : '');
      const note = oneLine(item.note);
      if (item.is_header) {
        section = food || note || section;
        continue;
      }
      const amount = !item.no_amount && typeof item.amount === 'number' ? amountText(item.amount) : '';
      const unit = oneLine(isObject(item.unit) ? item.unit.name : '');
      const line = [[amount, amount ? unit : '', food].filter(Boolean).join(' '), note].filter(Boolean).join(', ');
      if (line) ingredients.push({ text: line, section });
    }
    const instruction = text(step.instruction);
    if (instruction) steps.push(name ? `${name}\n${instruction}` : instruction);
  }
  const servingsText = oneLine(data.servings_text);
  return finish(
    {
      title: text(data.name),
      description: text(data.description),
      servings: servingsOf(data.servings),
      prep: minutesOf(data.working_time),
      cook: minutesOf(data.waiting_time),
      sourceUrl: text(data.source_url),
      notes: servingsText ? servingsText : '',
      tags: names(data.keywords),
      ingredients,
      steps,
    },
    photo,
  );
}

// ---------- Reading a file ----------

const ignored = (name: string) => name.startsWith('__MACOSX/') || /(^|\/)\.[^/]*$/.test(name);
const isGzip = (data: Uint8Array) => data[0] === 0x1f && data[1] === 0x8b;
const isZip = (data: Uint8Array) => data[0] === 0x50 && data[1] === 0x4b;
const folderOf = (name: string) => name.slice(0, name.lastIndexOf('/') + 1);
const IMAGE = /\.(jpe?g|png|webp)$/i;

function firstImage(files: Unzipped, folder: string, preferred: string[]): Blob | null {
  for (const name of preferred) if (files[folder + name]) return blobOf(files[folder + name], imageType(name));
  const found = Object.keys(files).find((name) => name.startsWith(folder) && IMAGE.test(name) && !ignored(name));
  return found ? blobOf(files[found], imageType(found)) : null;
}

function collect(results: (ImportedRecipe | null)[], format: AppFormat, unreadable: number): ReadExport {
  const recipes = results.filter((item): item is ImportedRecipe => item !== null);
  return { format, recipes, unreadable: unreadable + results.length - recipes.length };
}

function readZip(files: Unzipped): ReadExport {
  const names = Object.keys(files).filter((name) => !ignored(name) && !name.endsWith('/'));
  // A file that cannot be read counts as unreadable (in collect), like one without a title
  let unreadable = 0;
  const attempt = <T,>(read: () => T): T | null => {
    try {
      return read();
    } catch {
      return null;
    }
  };

  const paprika = names.filter((name) => name.toLowerCase().endsWith('.paprikarecipe'));
  if (paprika.length) {
    const read = paprika.map((name) => attempt(() => {
      const data = files[name];
      return paprikaRecipe(json(isGzip(data) ? gunzipSync(data) : data) as Json);
    }));
    return collect(read, 'paprika', unreadable);
  }

  // Mealie: recipes/<slug>/<slug>.json, the photo in recipes/<slug>/images/
  const mealie = names.filter((name) => /(^|\/)recipes\/([^/]+)\/\2\.json$/.test(name));
  if (mealie.length) {
    const read = mealie.map((name) => attempt(() => {
      const folder = folderOf(name);
      return mealieRecipe(json(files[name]) as Json, firstImage(files, `${folder}images/`, ['original.webp', 'original.jpg', 'original.png']));
    }));
    return collect(read, 'mealie', unreadable);
  }

  // Tandoor: a zip of zips, each with recipe.json and its image
  const inner = names.filter((name) => name.toLowerCase().endsWith('.zip'));
  if (inner.length) {
    const read = inner.map((name) => attempt(() => {
      const recipe = unzipSync(files[name]);
      const found = readZip(recipe);
      if (found.format !== 'tandoor') throw new UnknownExport();
      unreadable += found.unreadable;
      return found.recipes[0] ?? null;
    }));
    return collect(read, 'tandoor', unreadable);
  }

  // A folder per recipe with recipe.json: Nextcloud Cookbook (schema.org) or one Tandoor recipe
  const recipeFiles = names.filter((name) => /(^|\/)recipe\.json$/i.test(name));
  if (recipeFiles.length) {
    let format: AppFormat = 'nextcloud';
    const read = recipeFiles.map((name) => attempt(() => {
      const data = json(files[name]) as Json;
      const folder = folderOf(name);
      if (Array.isArray(data.steps) && !('recipeIngredient' in data)) {
        format = 'tandoor';
        return tandoorRecipe(data, firstImage(files, folder, ['image.jpeg', 'image.jpg', 'image.png', 'image.webp']));
      }
      return schemaRecipe(data, firstImage(files, folder, ['full.jpg', 'full.jpeg', 'full.png']));
    }));
    return collect(read, format, unreadable);
  }
  throw new UnknownExport();
}

/** The recipes in an export file; throws UnknownExport when it is none of the known formats. */
export function readExport(data: Uint8Array): ReadExport {
  if (isZip(data)) return readZip(unzipSync(data));
  if (isGzip(data)) {
    // One recipe exported from Paprika
    const recipe = paprikaRecipe(json(gunzipSync(data)) as Json);
    return collect([recipe], 'paprika', 0);
  }
  let parsed: unknown;
  try {
    parsed = json(data);
  } catch {
    throw new UnknownExport();
  }
  if (isObject(parsed) && 'recipeIngredient' in parsed) return collect([schemaRecipe(parsed, null)], 'nextcloud', 0);
  if (isObject(parsed) && Array.isArray(parsed.steps)) return collect([tandoorRecipe(parsed, null)], 'tandoor', 0);
  if (isObject(parsed) && Array.isArray(parsed.recipe_ingredient)) return collect([mealieRecipe(parsed, null)], 'mealie', 0);
  throw new UnknownExport();
}
