import { describe, expect, it, vi } from "vitest";

import { characterRows, playerRows, type PlayerDeps, type StoreClient } from "@/lib/player";

// The signed-in reads' failures (M27-30). The client is a stand-in (ADR-0012).

const UUID = "0b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a";
const ENV = { NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pk" };

function deps(error: { message: string } | null) {
  const from = vi.fn(() => {
    const answer = { data: error ? null : [{ id: UUID }], error };
    const q = {
      eq: () => q,
      in: () => q,
      then: (done: (v: typeof answer) => unknown) => Promise.resolve(answer).then(done),
    };
    return { select: () => q };
  });
  const client = { auth: { getUser: () => Promise.resolve({ error: null }) }, from } as unknown as StoreClient;
  const given: PlayerDeps = { env: ENV, accessToken: () => Promise.resolve("aaaaaaaa.bbbb"), client: () => client };
  return { given, from };
}

describe("the player's reads", () => {
  it("throw on a database error rather than showing nothing", async () => {
    const { given } = deps({ message: "boom" });
    await expect(characterRows(UUID, ["char gear"], given)).rejects.toThrow("characters: boom");
    await expect(playerRows(["char gear"], given)).rejects.toThrow("reports: boom");
  });

  it("never send a character id that is not a UUID", async () => {
    const { given, from } = deps(null);
    for (const bad of ["sandgraal-rizzen", "", "1; drop table reports"]) {
      expect(await characterRows(bad, ["char gear"], given)).toEqual({ kind: "not-found" });
    }
    expect(from).not.toHaveBeenCalled();
  });
});
