import { TERMS_VERSION } from "$lib/termsVersion";
import { fd, register } from "$lib/utils";
import {
  isPasswordLongEnough,
  PASSWORD_TOO_SHORT_MESSAGE,
} from "$lib/passwordPolicy";
import { redirect } from "@sveltejs/kit";

export const load = async ({ parent, fetch, url }) => {
  const { user } = await parent();
  if (user) redirect(307, `/${user.username}`);

  const index = Math.floor(Math.random() * 64) + 1;

  let challenge;
  try {
    // Use full URL for server-side fetch
    const baseUrl = url.origin;
    const response = await fetch(`${baseUrl}/api/backend/challenge`);
    if (!response.ok)
      throw new Error(`Challenge fetch failed: ${response.status}`);
    ({ challenge } = await response.json());
  } catch (e) {
    console.error("Challenge fetch error:", e);
    // Generate a random challenge as fallback
    challenge = Math.random().toString(36).substring(2, 15);
  }

  return { index, challenge };
};

export const actions = {
  default: async ({ cookies, request, fetch }) => {
    const ip = request.headers.get("cf-connecting-ip");
    const form = await fd(request);
    const {
      picture,
      username,
      password,
      confirm,
      termsAccepted,
      termsVersion,
    } = form;
    let { loginRedirect } = form;
    if (loginRedirect === "undefined") loginRedirect = undefined;

    if (!isPasswordLongEnough(password)) {
      return { status: 400, error: PASSWORD_TOO_SHORT_MESSAGE };
    }

    // Server-side password confirmation validation
    if (password !== confirm) {
      // Never log the password or its confirmation.
      console.log("[Register Action] Password mismatch");
      return { status: 400, error: "Passwords don't match" };
    }

    const accepted =
      termsAccepted === true ||
      termsAccepted === "true" ||
      termsAccepted === "on" ||
      termsAccepted === "1";
    if (!accepted || termsVersion !== TERMS_VERSION) {
      return {
        status: 400,
        error: "You must accept the latest Terms to create an account.",
      };
    }

    console.log("[Register Action] Starting registration for:", username);
    const user = {
      picture,
      username,
      password,
      termsVersion,
      termsAcceptedAt: new Date().toISOString(),
    };
    const result = await register(user, ip, cookies, loginRedirect, fetch);

    // If registration failed, return the error
    if (result && result.status === 400) {
      console.log(
        "[Register Action] Registration failed with error:",
        result.error,
      );
      return result;
    }

    console.log(
      "[Register Action] Registration successful, redirecting to profile",
    );
    // Short-lived flag so the app can create a wallet automatically for
    // this new account only. Existing sign-ins never get this cookie.
    cookies.set("dgen_just_registered", username, {
      path: "/",
      httpOnly: false,
      maxAge: 10 * 60,
      sameSite: "lax",
    });
    redirect(307, `/${username}`);
  },
};
