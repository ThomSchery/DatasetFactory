import type { CategoryInput } from "./types";

/** The exact character alphabet accepted by DatasetDefinitionEngine. */
export const CHARACTER_CLASS_ALPHABET: readonly string[] = [
  ..."-/0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
];

const CHARACTER_CLASSES = new Set(CHARACTER_CLASS_ALPHABET);

/**
 * A cheap hint for deciding whether the create affordance is useful.
 *
 * This is deliberately not Python `str.casefold()`: browsers expose no
 * equivalent Unicode table. The backend owns duplicate detection and a 409
 * returns the authoritative existing category to the picker.
 */
export function categoryNameDuplicateHintKey(
  value: string,
  fold = (name: string) => name.toLocaleLowerCase("pl"),
): string {
  const name = value.trim();
  return /^[A-Z]$/.test(name) ? name : fold(name);
}

export function looksLikeDuplicateCategoryName(
  existing: readonly string[],
  candidate: string,
): boolean {
  const candidateHint = categoryNameDuplicateHintKey(candidate);
  return existing.some((name) => categoryNameDuplicateHintKey(name) === candidateHint);
}

/**
 * Turns the filter text into the category contract without asking the operator
 * for a domain detail the name already determines. Letters keep the case entered by the operator.
 */
export function categoryInputFromName(value: string): CategoryInput | null {
  const name = value.trim();
  const codePoints = [...name];
  if (name === "" || codePoints.length > 200) {
    return null;
  }

  if (CHARACTER_CLASSES.has(name)) {
    return { kind: "character", name };
  }
  return { kind: "game", name };
}
