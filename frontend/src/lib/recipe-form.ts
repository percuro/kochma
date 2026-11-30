/** The recipe form writes ingredients and steps as plain text; this turns it into what the server takes and back. */
import { ingredientLine } from './recipes';
import type { Ingredient, IngredientLine } from './types';

/** A line that is a heading: "Teig:" or "For the dough:" (ends with a colon, starts with no amount). */
const HEADING = /^(?!\d)(.{1,80}):$/;

/** Lines of the textarea as ingredient lines; a line ending with a colon starts a section. */
export function linesFromText(text: string): IngredientLine[] {
  const result: IngredientLine[] = [];
  let section: string | null = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const heading = HEADING.exec(line);
    if (heading) section = heading[1].trim() || null;
    else result.push({ text: line.slice(0, 300), section });
  }
  return result;
}

export function textFromLines(lines: IngredientLine[]): string {
  const out: string[] = [];
  let section: string | null = null;
  for (const line of lines) {
    if (line.section !== section) {
      section = line.section;
      if (section) out.push(...(out.length ? ['', `${section}:`] : [`${section}:`]));
    }
    out.push(line.text);
  }
  return out.join('\n');
}

export function textFromIngredients(ingredients: Ingredient[], locale: string): string {
  return textFromLines(ingredients.map((item) => ({ text: ingredientLine(item, locale), section: item.section })));
}

/** One step per paragraph; text without an empty line has one step per line. */
export function stepsFromText(text: string): string[] {
  const normal = text.replace(/\r\n/g, '\n').trim();
  if (!normal) return [];
  const parts = /\n\s*\n/.test(normal) ? normal.split(/\n\s*\n/) : normal.split('\n');
  // A number in front ("1.", "2)") is the list's, not the step's
  return parts.map((part) => part.trim().replace(/^\d{1,2}[.)]\s+/, '')).filter(Boolean);
}

export const textFromSteps = (steps: string[]) => steps.join('\n\n');

export function tagsFromText(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/[,\n]/)
    .map((tag) => tag.trim().replace(/^#/, '').slice(0, 40))
    .filter((tag) => tag && !seen.has(tag.toLowerCase()) && seen.add(tag.toLowerCase()));
}

/** Minutes of a number field: empty is "not said". */
export function minutesFromText(text: string): number | null {
  const value = Number(text);
  return text.trim() && Number.isInteger(value) && value >= 0 ? value : null;
}
