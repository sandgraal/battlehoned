import { describe, expect, it } from "vitest";

import { removePlayerArt, sweepArtOrphans, SWEEP_LIMIT, type ArtBucket } from "@/lib/artstorage";

// A fake bucket: no Storage API, no network (ADR-0012).
const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function fake(paths: string[], opts: { stuck?: boolean; ilike?: boolean } = {}) {
  const held = new Set(paths);
  const removed: string[][] = [];
  const bucket: ArtBucket = {
    list(folder) {
      // The real listing can match the folder case-insensitively.
      const norm = (x: string) => (opts.ilike ? x.toLowerCase() : x);
      const first = [...held]
        .filter((p) => norm(p).startsWith(`${norm(folder)}/`))
        .map((p) => p.slice(folder.length + 1));
      return Promise.resolve(first.slice(0, 100));
    },
    remove(ps) {
      removed.push(ps);
      if (opts.stuck) return Promise.resolve(0);
      const gone = ps.filter((p) => held.delete(p));
      return Promise.resolve(gone.length);
    },
  };
  return { bucket, held, removed };
}

describe("removePlayerArt", () => {
  it("removes every object under the player's folder and nothing else", async () => {
    const mine = Array.from({ length: 130 }, (_, i) => `${ME}/${u(i)}`);
    const f = fake([...mine, `${OTHER}/${u(1)}`]);
    expect(await removePlayerArt(f.bucket, ME)).toBe(130);
    expect([...f.held]).toEqual([`${OTHER}/${u(1)}`]);
    expect(f.removed.flat().every((p) => p.startsWith(`${ME}/`))).toBe(true);
  });

  it("is a no-op for a player with no pictures", async () => {
    const f = fake([`${OTHER}/${u(1)}`]);
    expect(await removePlayerArt(f.bucket, ME)).toBe(0);
    expect(f.removed).toEqual([]);
  });

  it("refuses an id that is not a uuid before touching the bucket", async () => {
    const f = fake([`${OTHER}/${u(1)}`]);
    for (const bad of ["", "..", "a/b", `${ME}/`, "victim"]) {
      await expect(removePlayerArt(f.bucket, bad)).rejects.toThrow("bad player id");
    }
    expect(f.removed).toEqual([]);
  });

  it("does not let an unremovable entry (a sub-folder, a case-different match) block the delete", async () => {
    const f = fake([`${ME}/${u(1)}`, `${ME}/sub`], { stuck: true });
    await expect(removePlayerArt(f.bucket, ME)).resolves.toBe(0);
    // Each name is tried once, then left to the art_orphans() sweep.
    expect(f.removed.flat().sort()).toEqual([`${ME}/${u(1)}`, `${ME}/sub`].sort());
  });

  it("removes only paths under the exact player prefix", async () => {
    const me = "abcdefab-1111-4111-8111-111111111111";
    const other = `${me.toUpperCase()}/${u(2)}`;
    const f = fake([`${me}/${u(1)}`, other], { ilike: true });
    // The listing returns both names; the delete is not blocked and only
    // `${ME}/...` paths are asked to be removed.
    await expect(removePlayerArt(f.bucket, me)).resolves.toBe(1);
    expect(f.removed.flat().sort()).toEqual([`${me}/${u(1)}`, `${me}/${u(2)}`].sort());
    expect(f.held.has(other)).toBe(true);
  });

  it("propagates a listing or removal failure", async () => {
    const bucket: ArtBucket = { list: () => Promise.reject(new Error("art list")), remove: () => Promise.resolve(0) };
    await expect(removePlayerArt(bucket, ME)).rejects.toThrow("art list");
  });
});

describe("sweepArtOrphans", () => {
  it("removes the named orphans in batches and ignores blanks", async () => {
    const names = Array.from({ length: 230 }, (_, i) => `${OTHER}/${u(i)}`);
    const f = fake(names);
    expect(await sweepArtOrphans([...names, ""], f.bucket)).toBe(230);
    expect(f.held.size).toBe(0);
    expect(f.removed.map((b) => b.length)).toEqual([100, 100, 30]);
  });

  it("stops at the per-run ceiling", async () => {
    const names = Array.from({ length: SWEEP_LIMIT + 5 }, (_, i) => `${OTHER}/${u(i)}`);
    const f = fake(names);
    expect(await sweepArtOrphans(names, f.bucket)).toBe(SWEEP_LIMIT);
  });

  it("does nothing for an empty list", async () => {
    const f = fake([]);
    expect(await sweepArtOrphans([], f.bucket)).toBe(0);
    expect(f.removed).toEqual([]);
  });
});
