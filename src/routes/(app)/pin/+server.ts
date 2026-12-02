import { json } from "@sveltejs/kit";
import { dev } from "$app/environment";
import { auth } from "$lib/utils";
import { PUBLIC_DGEN_URL } from "$env/static/public";

const BACKEND_URL = PUBLIC_DGEN_URL || "http://localhost:3119";
const MAX_REMEMBER_SECONDS = 8 * 60 * 60;

// Check the PIN with the server. When right, remember it for the chosen time
// in an httpOnly cookie (not readable by page scripts) for the server-side
// payment pages. Wrong PINs count towards the server's per-account lockout.
export async function POST({ cookies, request, fetch }) {
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, message: "Invalid pin" }, { status: 400 });
  }
  const pin = String(body?.pin ?? "");
  if (!/^\d{6}$/.test(pin)) {
    return json({ ok: false, message: "Invalid pin" }, { status: 400 });
  }

  let r: Response;
  try {
    r = await fetch(`${BACKEND_URL}/pin`, {
      method: "POST",
      headers: { "content-type": "application/json", ...auth(cookies) },
      body: JSON.stringify({ pin }),
    });
  } catch {
    return json(
      { ok: false, message: "Could not check your PIN. Try again." },
      { status: 503 },
    );
  }

  if (r.status === 429) {
    const info = await r.json().catch(() => ({}));
    return json(
      {
        ok: false,
        message: info?.message || "Too many wrong PINs. Wait and try again.",
        retryAfter: info?.retryAfter,
      },
      { status: 429 },
    );
  }

  const ok = r.ok && (await r.json().catch(() => false)) === true;
  if (!ok) return json({ ok: false, message: "Invalid pin" });

  const seconds = Math.min(
    MAX_REMEMBER_SECONDS,
    Math.max(0, Math.floor(Number(body?.locktime) || 0)),
  );
  if (seconds > 0) {
    cookies.set("pin", pin, {
      path: "/",
      maxAge: seconds,
      httpOnly: true,
      secure: !dev,
      sameSite: "strict",
    });
  }
  return json({ ok: true });
}
