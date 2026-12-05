/**
 * Adding a recipe in one step: what was pasted is a link or a text, a draft becomes what the
 * server takes, and it is saved at once. Reading it through comes afterwards, on the recipe.
 */
import { apiFetch } from './api';
import { isSocialUrl } from './import-photos';
import { linesFromText, stepsFromText, tagsFromText, textFromLines, textFromSteps } from './recipe-form';
import type { Photo, Recipe, RecipeDraft, RecipeWrite } from './types';

export type QuickInput =
  | { kind: 'empty' }
  /** One address and nothing else; ``social`` is a post on a platform, read from its text */
  | { kind: 'url'; url: string; social: boolean }
  /** Anything else; ``link`` is the first address in it, kept as the source */
  | { kind: 'text'; text: string; link: string | null };

const ADDRESS = /^(?:https?:\/\/\S+|(?:[\w-]+\.)+[a-z]{2,}(?:[/?#]\S*)?)$/i;
const LINK = /https?:\/\/[^\s<>"')\]]+/i;

/** What someone pasted or typed into the one field. */
export function readInput(raw: string): QuickInput {
  const text = raw.trim();
  if (!text) return { kind: 'empty' };
  if (ADDRESS.test(text)) {
    const url = /^https?:\/\//i.test(text) ? text : `https://${text}`;
    return { kind: 'url', url, social: isSocialUrl(url) };
  }
  // A full stop or comma after the address belongs to the sentence
  return { kind: 'text', text, link: LINK.exec(text)?.[0].replace(/[.,;:!?]+$/, '') ?? null };
}

const TITLE_LENGTH = 160;
const wholeMinutes = (value: number | null | undefined) => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null);

/** A draft as the recipe the server saves: the same as the form would send for it unchanged. */
export function writeOfDraft(draft: RecipeDraft): RecipeWrite {
  return {
    title: draft.title.trim().slice(0, TITLE_LENGTH),
    description: draft.description?.trim() || null,
    servings: Math.max(1, Math.round(Number(draft.servings ?? 4)) || 1),
    prep_minutes: wholeMinutes(draft.prep_minutes),
    cook_minutes: wholeMinutes(draft.cook_minutes),
    source_url: draft.source_url?.trim() || null,
    source_name: draft.source_name?.trim() || null,
    notes: draft.notes?.trim() || null,
    prep_ahead: draft.prep_ahead?.trim() || null,
    meals: draft.meals ?? [],
    tags: tagsFromText(draft.tags.join(', ')),
    ingredients: linesFromText(textFromLines(draft.ingredients)),
    steps: stepsFromText(textFromSteps(draft.steps)),
  };
}

/**
 * A pasted text where nothing can read it (no model set up): its first line is the title, the
 * rest stays as written under the steps, for the form to sort.
 */
export function draftOfText(text: string, link: string | null = null): RecipeDraft {
  const lines = text.replace(/\r\n/g, '\n').trim().split('\n');
  const title = (lines.shift() ?? '').trim().replace(/^#+\s*/, '').slice(0, TITLE_LENGTH);
  const rest = lines.join('\n').trim();
  return {
    title,
    description: null,
    servings: null,
    prep_minutes: null,
    cook_minutes: null,
    source_url: link,
    source_name: null,
    tags: [],
    ingredients: [],
    steps: rest ? stepsFromText(rest) : [],
    image_url: null,
    warnings: [],
  };
}

export interface Saved {
  recipe: Recipe;
  /** The page's photo could not be taken along; the recipe is saved all the same */
  photoError: unknown;
}

/**
 * Save a draft as a recipe of the household, with the photo of its page unless ``photo`` is false (a demo).
 * ``key`` makes a repeated request one recipe.
 */
export async function saveDraft(groupId: number, draft: RecipeDraft, key: string, photo = true): Promise<Saved> {
  const base = `/v1/groups/${groupId}/recipes`;
  const recipe = await apiFetch<Recipe>(base, { method: 'POST', body: JSON.stringify(writeOfDraft(draft)), headers: { 'Idempotency-Key': key } });
  let photoError: unknown = null;
  if (draft.image_url && photo) {
    try {
      await apiFetch<Photo>(`${base}/${recipe.id}/photos/from-url`, { method: 'POST', body: JSON.stringify({ url: draft.image_url }) });
    } catch (error) {
      photoError = error;
    }
  }
  return { recipe, photoError };
}

/** What the recipe page is told about a recipe that was just saved unseen. */
export interface ImportedState {
  warnings: string[];
  photoFailed: boolean;
}
