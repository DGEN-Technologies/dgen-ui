import { describe, it, expect } from "vitest";
import {
  createReceiveWatch,
  pickMissedReceives,
  receiveSeenKey,
  MAX_CATCH_UP,
} from "./receiveWatch";
import type { RailPayment } from "$lib/rails/types";

const NOW = 1_800_000_000;

const pay = (over: Partial<RailPayment>): RailPayment => ({
  id: "p1",
  rail: "spark",
  direction: "receive",
  status: "complete",
  amountSat: 1000,
  feeSat: 0,
  timestamp: NOW - 60,
  method: "lightning",
  raw: {},
  ...over,
});

const memoryStore = () => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
};

describe("pickMissedReceives", () => {
  it("keeps only completed receives newer than the last seen", () => {
    const list = [
      pay({ id: "new", timestamp: NOW - 10 }),
      pay({ id: "old", timestamp: NOW - 500 }),
      pay({ id: "sent", direction: "send", timestamp: NOW - 5 }),
      pay({ id: "pending", status: "pending", timestamp: NOW - 5 }),
    ];
    const got = pickMissedReceives(list, NOW - 100, new Set(), NOW);
    expect(got.map((p) => p.id)).toEqual(["new"]);
  });

  it("skips receives already announced", () => {
    const got = pickMissedReceives(
      [pay({ id: "a" })],
      0,
      new Set(["spark:a"]),
      NOW,
    );
    expect(got).toEqual([]);
  });

  it("ignores receives older than the catch-up window", () => {
    const got = pickMissedReceives(
      [pay({ timestamp: NOW - 7 * 3600 })],
      0,
      new Set(),
      NOW,
    );
    expect(got).toEqual([]);
  });

  it("caps how many are announced at once", () => {
    const list = Array.from({ length: 6 }, (_, i) =>
      pay({ id: `p${i}`, timestamp: NOW - 100 + i }),
    );
    const got = pickMissedReceives(list, 0, new Set(), NOW);
    expect(got).toHaveLength(MAX_CATCH_UP);
    expect(got.at(-1)?.id).toBe("p5");
  });
});

describe("createReceiveWatch", () => {
  it("records a baseline on first run without announcing history", () => {
    const store = memoryStore();
    const watch = createReceiveWatch(store, "u1");
    expect(watch.catchUp([pay({ timestamp: NOW - 30 })], NOW)).toEqual([]);
    expect(store.data.get(receiveSeenKey("u1"))).toBe(String(NOW - 30));
  });

  it("announces a receive that arrived while the tab was away, once", () => {
    const store = memoryStore();
    store.setItem(receiveSeenKey("u1"), String(NOW - 100));
    const watch = createReceiveWatch(store, "u1");
    const list = [pay({ id: "missed", timestamp: NOW - 20 })];
    expect(watch.catchUp(list, NOW).map((p) => p.id)).toEqual(["missed"]);
    expect(watch.catchUp(list, NOW)).toEqual([]);
    // A fresh watcher (page reload) does not repeat it either.
    expect(createReceiveWatch(store, "u1").catchUp(list, NOW)).toEqual([]);
  });

  it("does not repeat a receive the live stream already announced", () => {
    const store = memoryStore();
    store.setItem(receiveSeenKey("u1"), String(NOW - 100));
    const watch = createReceiveWatch(store, "u1");
    const live = pay({ id: "live", timestamp: NOW - 5 });
    watch.markAnnounced(live);
    expect(watch.isAnnounced(live)).toBe(true);
    expect(watch.catchUp([live], NOW)).toEqual([]);
  });
});
