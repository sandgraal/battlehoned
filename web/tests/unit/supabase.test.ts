import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { supabaseSource, type Database } from "@/lib/data";
import { ShapeError } from "@/lib/validate";

import { constructedRow } from "./rows";

// No request leaves the test: the client is a stand-in (ADR-0012).

const config = { url: "https://example.supabase.co", publishableKey: "sb_publishable_constructed" };

function fakeClient(result: { data: unknown; error: { message: string } | null }) {
  const rpc = vi.fn(() => Promise.resolve(result));
  const from = vi.fn(() => {
    throw new Error("recaps are read through public_recap only, never a table or view");
  });
  return { client: { rpc, from } as unknown as SupabaseClient<Database>, rpc, from };
}

describe("the Supabase source", () => {
  const id = "0b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a";

  it("reads one recap through public_recap(recap_id), never a table or view", async () => {
    const { client, rpc, from } = fakeClient({ data: [constructedRow()], error: null });
    const recap = await supabaseSource(config, client).getPublicRecap(id);
    expect(rpc).toHaveBeenCalledWith("public_recap", { recap_id: id });
    expect(from).not.toHaveBeenCalled();
    expect(recap?.match_id).toBe(id);
    expect(recap?.player.name).toBe("Tinkerspark");
    expect(recap?.stats.killing_blows).toBe(6);
    expect(recap?.classes).toEqual([
      { class: "WARRIOR", kills: 3, deaths: 1 },
      { class: "ROGUE", kills: 0, deaths: 1 },
    ]);
    expect(recap?.opponent_count).toBe(3);
    expect(recap?.killed_by).toEqual([]);
    expect(recap?.player.class).toBe("MAGE");
    expect(recap?.player.level).toBe(29);
    expect(recap?.team_score).toEqual({ player_team: 3, enemy_team: 1 });
  });

  it("is null when the function returns no row", async () => {
    const { client } = fakeClient({ data: [], error: null });
    expect(await supabaseSource(config, client).getPublicRecap(id)).toBeNull();
  });

  it("never sends an id that is not a UUID", async () => {
    const { client, rpc } = fakeClient({ data: [constructedRow()], error: null });
    for (const bad of ["demo-wsg-0001", "", "1; drop table matches", `${id}x`]) {
      expect(await supabaseSource(config, client).getPublicRecap(bad)).toBeNull();
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("surfaces a database error instead of rendering nothing", async () => {
    const { client } = fakeClient({ data: null, error: { message: "boom" } });
    await expect(supabaseSource(config, client).getPublicRecap(id)).rejects.toThrow("public_recap");
  });

  it("rejects a row without character_claimed", async () => {
    const row = constructedRow();
    delete row.character_claimed;
    const { client } = fakeClient({ data: [row], error: null });
    await expect(supabaseSource(config, client).getPublicRecap(id)).rejects.toThrow(ShapeError);
  });

  it("rejects a malformed row rather than guessing", async () => {
    const { client } = fakeClient({ data: [{ ...constructedRow(), damage: "lots" }], error: null });
    await expect(supabaseSource(config, client).getPublicRecap(id)).rejects.toThrow(ShapeError);
  });
});
