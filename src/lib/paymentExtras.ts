/**
 * Extra facts about a payment that the detail page and history list should
 * show: the network fee, and a note the sender typed.
 */

type AnyPayment = Record<string, any> | null | undefined;

const num = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0;
  const n = typeof v === "bigint" ? Number(v) : Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Network fee in sats, from whichever field the source filled in. */
export function paymentFeeSat(p: AnyPayment): number {
  if (!p) return 0;
  return (
    num(p.feesSat) ||
    num(p.feeSat) ||
    num(p.fee) ||
    num(p.raw?.fees) ||
    num(p.details?.fees) ||
    0
  );
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * A note attached to the payment by the network: the LNURL comment the
 * sender added (Spark puts it in details.lnurlPayInfo.comment), or the
 * Liquid payer note.
 */
export function networkNote(p: AnyPayment): string {
  if (!p) return "";
  const d = p.details || {};
  return (
    text(d.lnurlPayInfo?.comment) ||
    text(d.lnurlReceiveMetadata?.senderComment) ||
    text(d.payerNote) ||
    text(p.raw?.details?.lnurlPayInfo?.comment) ||
    ""
  );
}

/** Ids a locally saved sent note may be stored under. */
export function paymentNoteIds(p: AnyPayment): {
  id?: string;
  paymentHash?: string;
} {
  if (!p) return {};
  const d = p.details || {};
  return {
    id: p.id ? String(p.id) : undefined,
    paymentHash:
      d.htlcDetails?.paymentHash ||
      d.paymentHash ||
      p.paymentHash ||
      p.raw?.details?.htlcDetails?.paymentHash ||
      undefined,
  };
}
