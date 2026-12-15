import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { lookupView, type LookupQuery } from "@/lib/blizzard";
import { fetchAccountId, fetchListing } from "@/lib/bnetauth";
import { itemSearchView } from "@/lib/gamedata";

// The recorded Blizzard answers (scripts/blizzard_capture.py, M26-23 and
// M26-36) replayed through the same readers the constructed ones are graded
// on. They exist once the owner has run the tool and committed its output;
// until then every test here is skipped and the constructed fixtures keep the
// suite honest. Nothing reaches Blizzard (ADR-0012).

const DIR = join(__dirname, "../../fixtures/blizzard/recorded");
const HAVE = existsSync(join(DIR, "manifest.json"));
type Entry = { file: string; status: number; request: string; kept?: boolean };
const manifest: Entry[] = HAVE ? (JSON.parse(readFileSync(join(DIR, "manifest.json"), "utf8")) as Entry[]) : [];
const entry = (f: string) => manifest.find((e) => e.file === f);
const read = (f: string): unknown => JSON.parse(readFileSync(join(DIR, f), "utf8"));

describe.skipIf(!HAVE)("recorded answers", () => {
  it("lookupView reads the recorded profile, equipment and media", () => {
    const p = entry("profile.json");
    if (!p || p.status !== 200) return;
    const m = /character\/([a-z]+)-([a-z]+)/.exec(p.request);
    if (!m) return;
    const first = m[1] ?? "";
    const second = m[2] ?? "";
    const q: LookupQuery = {
      region: "us",
      first: first.charAt(0).toUpperCase() + first.slice(1),
      second: second.charAt(0).toUpperCase() + second.slice(1),
    };
    const eq = entry("equipment.json");
    const md = entry("character-media.json");
    const v = lookupView(
      q,
      { profile: read("profile.json"), equipment: eq?.status === 200 ? read("equipment.json") : null, media: md?.status === 200 ? read("character-media.json") : null },
      "2026-12-15T00:00:00.000Z",
    );
    expect(v.fields.length).toBeGreaterThan(0);
  });

  it("every recorded item search reads as items", () => {
    for (const e of manifest.filter((m) => m.file.startsWith("item-search-") && m.status === 200)) {
      const v = itemSearchView({ region: "us", text: "x" }, read(e.file), "2026-12-15T00:00:00.000Z");
      expect(v.items.length).toBeGreaterThan(0);
    }
  });

  it("fetchAccountId reads the recorded /userinfo", async () => {
    const e = entry("userinfo.json");
    if (!e || e.status !== 200) return;
    const f = () => Promise.resolve(new Response(readFileSync(join(DIR, e.file)), { status: 200 }));
    expect(await fetchAccountId("token", f)).toMatch(/^[0-9]{1,20}$/);
  });

  it("fetchListing handles each recorded region exactly as Blizzard answered it", async () => {
    const regions = manifest.filter((m) => /^user-wow-(us|eu|kr|tw)\.json$/.test(m.file));
    if (regions.length === 0) return;
    const f = (url: string) => {
      const host = new URL(url).hostname.slice(0, 2);
      const e = entry(`user-wow-${host}.json`);
      const body = e && e.kept !== false ? readFileSync(join(DIR, e.file)) : "";
      return Promise.resolve(new Response(body, { status: e?.status ?? 404 }));
    };
    const listing = await fetchListing("token", f, () => {});
    // A 404 is "no account in that region" and keeps the list complete; any
    // other failure (a 403 included) makes it incomplete, and the site says so.
    const failed = regions.some((r) => r.status !== 200 && r.status !== 404);
    expect(listing.complete).toBe(!failed);
    const listed = regions.some((r) => r.status === 200 && r.kept !== false);
    if (!listed) expect(listing.listed).toBe(false);
  });

  it("holds no token, email or battletag shape", () => {
    for (const e of manifest.filter((m) => m.kept !== false)) {
      const text = readFileSync(join(DIR, e.file), "utf8");
      expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
      expect(text).not.toMatch(/\w#\d{4,}/);
      expect(text).not.toMatch(/"[A-Za-z0-9_-]{24,}"/);
    }
  });
});
