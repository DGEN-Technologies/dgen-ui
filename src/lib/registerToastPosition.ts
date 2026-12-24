/** Class set on <html> while the /register page is open. */
export const REGISTER_TOAST_TOP_CLASS = "dgen-register-toast-top";

/** Widest screen where the /register toast moves to the top. */
export const REGISTER_TOAST_TOP_MAX_WIDTH = 480;

export function isRegisterPath(pathname: string): boolean {
  const clean = (pathname || "")
    .split("?")[0]
    .split("#")[0]
    .replace(/\/+$/, "");
  return clean === "/register";
}

export function shouldMoveRegisterToastToTop(
  pathname: string,
  viewportWidth: number,
): boolean {
  return (
    isRegisterPath(pathname) &&
    Number.isFinite(viewportWidth) &&
    viewportWidth <= REGISTER_TOAST_TOP_MAX_WIDTH
  );
}
