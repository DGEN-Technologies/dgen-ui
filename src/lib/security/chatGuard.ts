import * as bip39 from "bip39";

const ENGLISH_WORDS = new Set<string>(bip39.wordlists?.english ?? []);

export interface ChatGuardResult {
  blocked: boolean;
  reason?: "seed-phrase" | "pin";
  message?: string;
}

const SEED_WARNING =
  "For your security, never enter your 12-word or 24-word recovery phrase in chat. Message was not sent.";
const PIN_WARNING =
  "For your security, never enter your 6-digit wallet PIN in chat. Message was not sent.";

function containsBip39Phrase(text: string): boolean {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.length < 12) return false;

  for (const windowSize of [24, 12]) {
    if (words.length < windowSize) continue;
    const minValid = windowSize === 24 ? 22 : 11;
    for (let i = 0; i <= words.length - windowSize; i++) {
      const slice = words.slice(i, i + windowSize);
      const phrase = slice.join(" ");
      if (bip39.validateMnemonic(phrase)) return true;
      let validCount = 0;
      for (const w of slice) {
        if (ENGLISH_WORDS.has(w)) validCount += 1;
      }
      if (validCount >= minValid) return true;
    }
  }
  return false;
}

function containsPin(text: string): boolean {
  const trimmed = text.trim();
  // Standalone 6-digit PIN (e.g. "123456" or "123 456")
  if (/^\d{6}$/.test(trimmed) || /^\d{3}\s\d{3}$/.test(trimmed)) {
    return true;
  }
  // Explicit PIN / passcode mention followed by 6 digits
  if (/\b(?:pin|passcode)\b[^\d]{0,16}\b\d{6}\b/i.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Inspect outbound chat text before sending to prevent accidental exfiltration
 * of 12/24-word recovery phrases or 6-digit wallet PINs (H-2).
 */
export function detectSensitiveChatInput(text: string): ChatGuardResult {
  if (!text || typeof text !== "string") {
    return { blocked: false };
  }
  if (containsBip39Phrase(text)) {
    return { blocked: true, reason: "seed-phrase", message: SEED_WARNING };
  }
  if (containsPin(text)) {
    return { blocked: true, reason: "pin", message: PIN_WARNING };
  }
  return { blocked: false };
}
