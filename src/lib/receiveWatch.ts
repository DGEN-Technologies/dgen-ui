/**
 * Catch up on "Payment Received" notices the live event stream missed.
 *
 * The toast is driven by Spark's paymentSucceeded event, but that listener
 * is only attached while this tab holds a connected wallet. When the tab is
 * hidden the layout drops the listener (and may disconnect), and a payment
 * that lands then, or while the wallet reconnects and syncs, never produces
 * an event here. History still updates on the next refresh, so the money
 * shows up silently with no notice. This module compares the payment list
 * against the newest receive already seen and announces anything newer.
 */
import type { RailPayment } from "$lib/rails/types";

/** Payments older than this are history, not news, even if never seen. */
export const CATCH_UP_WINDOW_SEC = 6 * 60 * 60;
/** Never flood the screen after a long absence. */
export const MAX_CATCH_UP = 3;

export const receiveSeenKey = (userId: string) =>
  `dgen_last_receive_seen_${userId}`;

const keyOf = (p: RailPayment) => `${p.rail}:${p.id}`;

/**
 * The completed receives newer than `sinceSec` that were not announced yet,
 * oldest first, capped at MAX_CATCH_UP (the newest ones are kept).
 */
export function pickMissedReceives(
  payments: RailPayment[],
  sinceSec: number,
  announced: Set<string>,
  nowSec: number,
): RailPayment[] {
  const floor = Math.max(sinceSec, nowSec - CATCH_UP_WINDOW_SEC);
  return payments
    .filter(
      (p) =>
        p.direction === "receive" &&
        p.status === "complete" &&
        p.amountSat > 0 &&
        Number(p.timestamp) > floor &&
        !announced.has(keyOf(p)),
    )
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-MAX_CATCH_UP);
}

interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function createReceiveWatch(store: KeyValueStore, userId: string) {
  const announced = new Set<string>();
  const key = receiveSeenKey(userId);

  const readSeen = (): number | null => {
    try {
      const raw = store.getItem(key);
      if (raw === null) return null;
      const n = Number(raw);
      return Number.isFinite(n) ? n : null;
    } catch {
      return null;
    }
  };

  const writeSeen = (sec: number) => {
    const current = readSeen();
    if (current !== null && current >= sec) return;
    try {
      store.setItem(key, String(sec));
    } catch {
      // Storage full or blocked: the in-memory set still prevents repeats.
    }
  };

  return {
    /** True when this receive was already announced, live or by catch-up. */
    isAnnounced(payment: RailPayment): boolean {
      return announced.has(keyOf(payment));
    },

    /** Record a receive the live stream already announced. */
    markAnnounced(payment: RailPayment) {
      announced.add(keyOf(payment));
      if (payment.status === "complete" && payment.timestamp) {
        writeSeen(Number(payment.timestamp));
      }
    },

    /**
     * Return the receives to announce now and remember them. The first run
     * for a user only records a baseline, so existing history is never
     * announced as new.
     */
    catchUp(payments: RailPayment[], nowSec: number): RailPayment[] {
      const newest = payments
        .filter((p) => p.direction === "receive" && p.status === "complete")
        .reduce((max, p) => Math.max(max, Number(p.timestamp) || 0), 0);
      const seen = readSeen();
      if (seen === null) {
        writeSeen(newest || nowSec);
        return [];
      }
      const missed = pickMissedReceives(payments, seen, announced, nowSec);
      for (const p of missed) announced.add(keyOf(p));
      if (newest) writeSeen(newest);
      return missed;
    },
  };
}
