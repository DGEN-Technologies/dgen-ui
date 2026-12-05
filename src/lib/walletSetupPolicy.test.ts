import { describe, expect, it } from "vitest";
import { decideWalletSetup, watchOnlyRegistration } from "./walletSetupPolicy";

describe("decideWalletSetup", () => {
  it("auto-creates only right after a new registration when the server has no wallet", () => {
    expect(
      decideWalletSetup({
        localStatus: "none",
        serverInitialized: false,
        justRegistered: true,
      }),
    ).toBe("auto-create");
    expect(
      decideWalletSetup({
        localStatus: "none",
        serverInitialized: null,
        justRegistered: true,
      }),
    ).toBe("auto-create");
  });

  it("does not auto-create when the server already has a wallet for the account", () => {
    expect(
      decideWalletSetup({
        localStatus: "none",
        serverInitialized: true,
        justRegistered: true,
      }),
    ).toBe("restore");
  });

  it("shows a restore-first screen when an existing account has no local wallet", () => {
    expect(
      decideWalletSetup({
        localStatus: "none",
        serverInitialized: false,
        justRegistered: false,
      }),
    ).toBe("restore");
    expect(
      decideWalletSetup({
        localStatus: "none",
        serverInitialized: null,
        justRegistered: false,
      }),
    ).toBe("restore");
    expect(
      decideWalletSetup({
        localStatus: "missing",
        serverInitialized: true,
        justRegistered: false,
      }),
    ).toBe("restore");
  });

  it("leaves unreadable and unavailable wallets to their own screens", () => {
    expect(
      decideWalletSetup({
        localStatus: "unreadable",
        serverInitialized: false,
        justRegistered: true,
      }),
    ).toBe("unreadable");
    expect(
      decideWalletSetup({
        localStatus: "unavailable",
        serverInitialized: false,
        justRegistered: true,
      }),
    ).toBe("unavailable");
    expect(
      decideWalletSetup({
        localStatus: "ready",
        serverInitialized: true,
        justRegistered: false,
      }),
    ).toBe("open");
  });
});

describe("watchOnlyRegistration", () => {
  it("will not let a new wallet overwrite a server link that already exists", () => {
    expect(
      watchOnlyRegistration({
        pendingKind: "created",
        serverInitialized: true,
      }),
    ).toBe("skip-clear");
  });

  it("registers a new wallet only when the server has no link yet", () => {
    expect(
      watchOnlyRegistration({
        pendingKind: "created",
        serverInitialized: false,
      }),
    ).toBe("post");
  });

  it("keeps a retry token when the server check failed after a create", () => {
    expect(
      watchOnlyRegistration({
        pendingKind: "created",
        serverInitialized: null,
      }),
    ).toBe("skip-keep");
  });

  it("lets a restore update the server link", () => {
    expect(
      watchOnlyRegistration({
        pendingKind: "restored",
        serverInitialized: true,
      }),
    ).toBe("post");
  });
});
