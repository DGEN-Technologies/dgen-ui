import { describe, it, expect } from "vitest";
import {
  backupWordMatches,
  normalizeBackupWord,
  phraseWords,
  wrongBackupWords,
} from "./backupCheck";

describe("normalizeBackupWord", () => {
  it("ignores case, spaces, invisible characters and stray punctuation", () => {
    expect(normalizeBackupWord(" Abandon ")).toBe("abandon");
    expect(normalizeBackupWord("abandon\u00a0")).toBe("abandon");
    expect(normalizeBackupWord("\u200babandon")).toBe("abandon");
    expect(normalizeBackupWord("abandon.")).toBe("abandon");
    expect(normalizeBackupWord("abandon,")).toBe("abandon");
    expect(normalizeBackupWord("ＡＢＡＮＤＯＮ")).toBe("abandon");
  });
});

describe("backupWordMatches", () => {
  it("accepts the right word typed loosely", () => {
    expect(backupWordMatches("Zoo. ", "zoo")).toBe(true);
  });
  it("rejects a different word and an empty answer", () => {
    expect(backupWordMatches("zone", "zoo")).toBe(false);
    expect(backupWordMatches("", "zoo")).toBe(false);
    expect(backupWordMatches(undefined, "")).toBe(false);
  });
});

describe("phraseWords", () => {
  it("does not shift positions on double spaces or line breaks", () => {
    const words = phraseWords(" alpha  bravo\ncharlie\t delta ");
    expect(words).toEqual(["alpha", "bravo", "charlie", "delta"]);
    expect(words[2]).toBe("charlie");
  });
});

describe("wrongBackupWords", () => {
  it("returns only the positions that do not match", () => {
    const words = ["alpha", "bravo", "charlie", "delta"];
    expect(
      wrongBackupWords(words, [0, 2, 3], {
        0: "Alpha",
        2: "charly",
        3: "delta.",
      }),
    ).toEqual([2]);
  });
});
