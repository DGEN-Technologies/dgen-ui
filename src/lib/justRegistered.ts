// A short-lived flag set at the end of account registration so the app
// can create a wallet automatically, and only then. Existing sign-ins
// must not use this path.

export const JUST_REGISTERED_KEY = "dgen_just_registered";

export const markJustRegistered = (username: string) => {
  if (!username) return;
  try {
    sessionStorage.setItem(JUST_REGISTERED_KEY, username);
  } catch {}
};

const readCookie = (name: string): string => {
  if (typeof document === "undefined") return "";
  const parts = document.cookie.split("; ");
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq) === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1));
      } catch {
        return part.slice(eq + 1);
      }
    }
  }
  return "";
};

const clearCookie = (name: string) => {
  if (typeof document === "undefined") return;
  document.cookie = `${name}=; path=/; max-age=0`;
};

export const consumeJustRegistered = (identity: string): boolean => {
  if (!identity) return false;
  let stored = "";
  try {
    stored = sessionStorage.getItem(JUST_REGISTERED_KEY) || "";
    if (stored) sessionStorage.removeItem(JUST_REGISTERED_KEY);
  } catch {}
  const cookieVal = readCookie(JUST_REGISTERED_KEY);
  if (cookieVal) clearCookie(JUST_REGISTERED_KEY);
  const value = stored || cookieVal;
  return value === identity;
};
