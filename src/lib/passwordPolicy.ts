// Matches the server minimum (dgen-server MIN_PASSWORD_LENGTH, audit M-3) so
// people get friendly feedback before the server rejects a short password.
export const MIN_PASSWORD_LENGTH = 10;

export const PASSWORD_TOO_SHORT_MESSAGE = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;

export const isPasswordLongEnough = (password: unknown): boolean =>
  typeof password === "string" && password.length >= MIN_PASSWORD_LENGTH;
