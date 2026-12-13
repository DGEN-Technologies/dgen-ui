import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  LNURL_DOMAIN,
  _resetDomainMove,
  moveToCurrentDomain,
  type SparkLightningAddress,
} from "./spark";

const addr = (a: string): SparkLightningAddress => ({
  username: a.split("@")[0],
  lightningAddress: a,
  description: "",
  lnurl: "",
});

beforeEach(() => _resetDomainMove());

describe("moveToCurrentDomain", () => {
  it("leaves an address already on the current domain alone", async () => {
    const register = vi.fn();
    const cur = addr(`alice@${LNURL_DOMAIN}`);
    expect(await moveToCurrentDomain(cur, register)).toBe(cur);
    expect(register).not.toHaveBeenCalled();
  });

  it("moves an address from an old domain, same username", async () => {
    const register = vi.fn(async (u: string) => addr(`${u}@${LNURL_DOMAIN}`));
    const res = await moveToCurrentDomain(addr("alice@old.example"), register);
    expect(register).toHaveBeenCalledWith("alice", undefined);
    expect(res.lightningAddress).toBe(`alice@${LNURL_DOMAIN}`);
  });

  it("keeps the old, working address when the move fails, and tries once", async () => {
    const register = vi.fn(async () => {
      throw new Error("username taken");
    });
    const old = addr("bob@old.example");
    expect(await moveToCurrentDomain(old, register)).toBe(old);
    expect(await moveToCurrentDomain(old, register)).toBe(old);
    expect(register).toHaveBeenCalledTimes(1);
  });
});
