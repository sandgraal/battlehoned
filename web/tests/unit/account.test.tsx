import type { SupabaseClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SignedInPanel } from "@/components/account/SignedInPanel";
import { failureWords } from "@/components/account/SignIn";
import { playerClient, readAccount } from "@/lib/account";
import { FAILURE_WORDS } from "@/lib/bnetauth";

// Constructed rows and a stand-in client: nothing reaches Supabase.

const CONFIG = { url: "https://db.example", publishableKey: "publishable" };

function fake(tables: Record<string, unknown[] | null>, user: string | null = "user-1") {
  const asked: { table: string; filters: [string, unknown][] }[] = [];
  const client = {
    auth: {
      getUser: () =>
        Promise.resolve(user ? { data: { user: { id: user } }, error: null } : { data: { user: null }, error: {} }),
    },
    from(table: string) {
      const q = { table, filters: [] as [string, unknown][] };
      asked.push(q);
      const rows = tables[table];
      const result = rows ? { data: rows, error: null } : { data: null, error: {} };
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => {
          q.filters.push([column, value]);
          return chain;
        },
        order: () => chain,
        then: (done: (v: unknown) => unknown) => Promise.resolve(result).then(done),
      };
      return chain;
    },
  };
  return { asked, make: () => client as unknown as SupabaseClient };
}

describe("readAccount", () => {
  it("marks which listed characters are claimed, asking only for this player's rows", async () => {
    const db = fake({
      bnet_listed: [
        { region: "us", name: "Sandgraal-Rizzen" },
        { region: "us", name: "Otherchar-Rizzen" },
      ],
      characters: [{ region: "us", name: "sandgraal-rizzen" }],
    });
    const account = await readAccount(CONFIG, "ACCESSTOKEN123", db.make);
    expect(account?.characters).toEqual([
      { region: "us", name: "Sandgraal-Rizzen", claimed: true },
      { region: "us", name: "Otherchar-Rizzen", claimed: false },
    ]);
    for (const q of db.asked) expect(q.filters).toContainEqual(["player_id", "user-1"]);
  });

  it("is signed out without a token or with one Supabase refuses", async () => {
    const db = fake({ bnet_listed: [], characters: [] }, null);
    expect(await readAccount(CONFIG, undefined, db.make)).toBeNull();
    expect(await readAccount(CONFIG, "ACCESSTOKEN123", db.make)).toBeNull();
    expect(db.asked).toEqual([]);
  });

  it("stays signed in when a list cannot be read", async () => {
    const db = fake({ bnet_listed: null, characters: [] });
    expect(await readAccount(CONFIG, "ACCESSTOKEN123", db.make)).toEqual({ characters: null });
  });

  it("builds a client that asks as the player, never with the service key", () => {
    const client = playerClient(CONFIG, "ACCESSTOKEN123") as unknown as { headers: Record<string, string> };
    expect(client.headers.Authorization).toBe("Bearer ACCESSTOKEN123");
  });
});

describe("/me words and panel", () => {
  it("says only its own failure words", () => {
    expect(failureWords("denied")).toBe(FAILURE_WORDS.denied);
    expect(failureWords("ok")).toBeNull();
    expect(failureWords("toString")).toBeNull();
    expect(failureWords(undefined)).toBeNull();
  });

  it("shows the characters and the unlink and delete controls", () => {
    const html = renderToStaticMarkup(
      <SignedInPanel
        justSignedIn
        site={null}
        account={{ characters: [{ region: "us", name: "Sandgraal-Rizzen", claimed: true }] }}
      />,
    );
    expect(html).toContain("Sandgraal-Rizzen (US)");
    expect(html).toContain("synced from your computer");
    expect(html).not.toContain("claimed");
    expect(html).toContain("signout");
    expect(html).toContain("account-unlink");
    expect(html).toContain("account-delete");
    // Nothing is removed without the second press.
    expect(html).not.toContain("account-confirm");
  });
});
