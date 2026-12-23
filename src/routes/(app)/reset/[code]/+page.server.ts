import { fail, redirect } from "@sveltejs/kit";
import { fd, p, login } from "$lib/utils";
import {
  isPasswordLongEnough,
  PASSWORD_TOO_SHORT_MESSAGE,
} from "$lib/passwordPolicy";

const TWO_FACTOR_MESSAGE =
  "Enter the current 6-digit code from your authenticator app.";

export const actions = {
  default: async ({ cookies, params, request, fetch }) => {
    const ip = request.headers.get("cf-connecting-ip");
    let error;

    const { code } = params;
    const form = await fd(request);
    const { password } = form;
    // The server reads the authenticator code from "token". "code" in the
    // body is the emailed reset code, so it must not be reused here.
    const token = String(form.token ?? "").replace(/\s+/g, "");

    if (!isPasswordLongEnough(password)) {
      return fail(400, {
        error: PASSWORD_TOO_SHORT_MESSAGE,
        twoFactor: !!token,
      });
    }
    if (token && !/^\d{6}$/.test(token)) {
      return fail(400, {
        error: "The authenticator code is 6 digits.",
        twoFactor: true,
      });
    }

    try {
      const body: Record<string, string> = { code, password };
      if (token) body.token = token;
      const user = await p("/reset", body, fetch);
      user.password = password;

      try {
        await login(user, cookies, ip);
        error = null;
      } catch (e: any) {
        error ||= e.message;
      }

      if (error) return fail(400, { error });
      redirect(307, `/${user.username}`);
    } catch (e: any) {
      console.log(e.message);
      const message = String(e?.message ?? "");
      if (/2FA/i.test(message)) {
        return fail(400, { error: TWO_FACTOR_MESSAGE, twoFactor: true });
      }
      return fail(400, { error: message });
    }
  },
};
