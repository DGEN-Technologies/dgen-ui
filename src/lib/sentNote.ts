/**
 * Notes typed on the send screen for payments that the network does not
 * carry a note for (plain Lightning invoices, or Lightning addresses that
 * do not allow comments). Kept on this device in IndexedDB, keyed by the
 * payment id (and the payment hash when known), so the history list and the
 * payment detail page can show them. Never holds anything secret.
 */
import { SecureStorage } from "./secureStorage";

const PREFIX = "sentNote_";
const indexKey = PREFIX + "index";
const MAX_NOTES = 500;

export interface SentNoteIds {
  id?: string | null;
  paymentHash?: string | null;
}

const clean = (v: string | null | undefined) =>
  typeof v === "string" ? v.trim() : "";

async function ready() {
  const storage = SecureStorage.getInstance();
  await storage.init();
  return storage;
}

/** Save a note for a sent payment. Empty notes are not saved. */
export async function saveSentNote(
  ids: SentNoteIds,
  note: string | null | undefined,
): Promise<void> {
  const text = clean(note);
  const keys = [clean(ids.id), clean(ids.paymentHash)].filter(Boolean);
  if (!text || keys.length === 0) return;
  try {
    const storage = await ready();
    for (const k of keys) await storage.writeRaw(PREFIX + k, { note: text });
    const index = ((await storage.readRaw(indexKey)) as string[] | null) || [];
    const next = [...index.filter((k) => !keys.includes(k)), ...keys];
    while (next.length > MAX_NOTES) {
      const old = next.shift();
      if (old) await storage.remove(PREFIX + old).catch(() => {});
    }
    await storage.writeRaw(indexKey, next);
  } catch {
    // Best effort only.
  }
}

/** Read the saved note for a payment, or "" when there is none. */
export async function readSentNote(ids: SentNoteIds): Promise<string> {
  const keys = [clean(ids.id), clean(ids.paymentHash)].filter(Boolean);
  if (keys.length === 0) return "";
  try {
    const storage = await ready();
    for (const k of keys) {
      const v = (await storage.readRaw(PREFIX + k)) as { note?: string } | null;
      if (v?.note) return v.note;
    }
  } catch {}
  return "";
}

/** All saved notes, keyed by payment id or payment hash. */
export async function readAllSentNotes(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    const storage = await ready();
    const index = ((await storage.readRaw(indexKey)) as string[] | null) || [];
    for (const k of index) {
      const v = (await storage.readRaw(PREFIX + k)) as { note?: string } | null;
      if (v?.note) out[k] = v.note;
    }
  } catch {}
  return out;
}
