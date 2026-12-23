import getRates from "$lib/rates";
import { redirect } from "@sveltejs/kit";

export async function load({ depends, parent, fetch }) {
  depends("app:payments");
  depends("app:items");

  const { subject, user } = await parent();

  // Redirect to home if viewing someone else's profile
  // Only the user themselves can view their own profile
  if (!user || user.id !== subject.id) {
    throw redirect(303, "/");
  }

  const rates = await getRates(fetch);

  // Profile page will get accounts data from browser SDK
  // Server no longer provides wallet data
  // usdRate lets the home balance convert a USD balance (USDB) into the
  // user's own display currency without mixing currencies.
  const rateFor = (code: string) =>
    rates?.[code] ?? rates?.[code.toLowerCase()] ?? rates?.[code.toUpperCase()];
  return {
    rate: rateFor(String(subject.currency || "USD")),
    usdRate: rateFor("USD"),
  };
}
