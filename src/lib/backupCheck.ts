/**
 * Comparing a typed backup word with the recovery phrase.
 *
 * A plain trim().toLowerCase() let invisible differences through as "wrong":
 * a non-breaking or zero-width space from a paste or a phone keyboard, a
 * trailing full stop or comma that iOS adds after a double space, a smart
 * capital from autocorrect, or a phrase stored with a double space or line
 * break, which shifted every word after it by one position.
 */

const INVISIBLE = /[\s\u00a0\u200b-\u200d\u2060\ufeff]+/g;

/** Lowercase letters only, as BIP39 English words are. */
export function normalizeBackupWord(input: string | null | undefined): string {
  return (input ?? "")
    .normalize("NFKC")
    .replace(INVISIBLE, "")
    .toLowerCase()
    .replace(/^[^a-z]+|[^a-z]+$/g, "");
}

/** The phrase as a word list, robust to extra spaces and line breaks. */
export function phraseWords(phrase: string | null | undefined): string[] {
  return (phrase ?? "")
    .normalize("NFKC")
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

export function backupWordMatches(
  typed: string | null | undefined,
  expected: string,
): boolean {
  const want = normalizeBackupWord(expected);
  return want.length > 0 && normalizeBackupWord(typed) === want;
}

/** Zero-based positions whose typed word does not match. */
export function wrongBackupWords(
  words: string[],
  checks: number[],
  answers: Record<number, string | undefined>,
): number[] {
  return checks.filter((i) => !backupWordMatches(answers[i], words[i] ?? ""));
}
