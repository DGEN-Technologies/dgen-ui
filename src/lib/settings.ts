import { auth, fd, post } from "$lib/utils";
import { fail } from "@sveltejs/kit";
import {
  isPasswordLongEnough,
  PASSWORD_TOO_SHORT_MESSAGE,
} from "$lib/passwordPolicy";

type Error = {
  message: string;
};

export default async ({ cookies, request, fetch }) => {
  const form = await fd(request);

  if (form.tab === "account") {
    form.notify = form.notify === "on";
    form.push = form.push === "on";
    form.nip5 = form.nip5 === "on";
    form.prompt = form.prompt === "on";
    form.autowithdraw = form.autowithdraw === "on";
  }

  if (
    typeof form.password === "string" &&
    form.password.length > 0 &&
    !isPasswordLongEnough(form.password)
  ) {
    return fail(400, { message: PASSWORD_TOO_SHORT_MESSAGE });
  }

  try {
    const { user } = await post("/user", form, auth(cookies), fetch);

    if (user.language) cookies.set("lang", user.language, { path: "/" });

    return { user, success: true };
  } catch (e) {
    const { message } = e as Error;
    return fail(400, { message });
  }
};
