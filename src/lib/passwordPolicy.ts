// Matches the server minimum (dgen-server MIN_PASSWORD_LENGTH) so
// people get friendly feedback before the server rejects a short password.
// Note: as of December 2026 dgen-server still requires 10 characters.
export const MIN_PASSWORD_LENGTH = 6;

export const PASSWORD_TOO_SHORT_MESSAGE = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;

export const isPasswordLongEnough = (password: unknown): boolean =>
  typeof password === "string" && password.length >= MIN_PASSWORD_LENGTH;

export type PasswordStrength = "weak" | "medium" | "strong";

export const PASSWORD_STRENGTH_LABELS: Record<PasswordStrength, string> = {
  weak: "Weak",
  medium: "Medium",
  strong: "Strong",
};

export const PASSWORD_STRENGTH_SUGGESTION =
  "For a strong password, use 10+ characters with letters and numbers.";

const hasLetter = (value: string) => /[a-z]/i.test(value);
const hasNumber = (value: string) => /[0-9]/.test(value);

// Strong: 10+ characters with both letters and numbers.
// Medium: allowed length (6+) and either 10+ characters or both letters and numbers.
// Weak: everything else, including anything shorter than the minimum.
export const getPasswordStrength = (
  password: unknown,
): PasswordStrength | null => {
  if (typeof password !== "string" || password.length === 0) return null;
  const mixed = hasLetter(password) && hasNumber(password);
  if (password.length >= 10 && mixed) return "strong";
  if (
    password.length >= MIN_PASSWORD_LENGTH &&
    (password.length >= 10 || mixed)
  )
    return "medium";
  return "weak";
};
