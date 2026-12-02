/**
 * Copy a secret (recovery phrase) and clear the clipboard after `clearAfterMs`
 * if it still holds that secret. When the clipboard cannot be read back
 * (permission refused), it is cleared anyway: for a recovery phrase it is
 * safer to lose whatever else might be there than to leave the phrase.
 * Returns a function that cancels the pending clear.
 */
export const copySensitive = async (
  text: string,
  clearAfterMs = 45_000,
  clipboard:
    | Pick<Clipboard, "writeText" | "readText">
    | undefined = typeof navigator !== "undefined"
    ? navigator.clipboard
    : undefined,
): Promise<() => void> => {
  if (!clipboard?.writeText) {
    throw new Error("Clipboard is not available");
  }
  await clipboard.writeText(text);

  const timer = setTimeout(async () => {
    try {
      let current: string | null = null;
      try {
        current = await clipboard.readText();
      } catch {
        current = null; // cannot read: clear to be safe
      }
      if (current === null || current === text) {
        await clipboard.writeText("");
      }
    } catch {
      // Clearing is best effort (for example the page lost focus).
    }
  }, clearAfterMs);

  return () => clearTimeout(timer);
};
