import { writeFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  isGamePath,
  readListing,
  restorePlan,
  snapCreatePlan,
  undoPlan,
} from "@/components/backups/backupPlans";
import { readExtras } from "@/app/backups/data";
import { readPlan } from "@/lib/plans";

import profileList from "../../fixtures/reports/profile-list.json";
import snapVerify from "../../fixtures/reports/snap-verify.json";

// The Backups page's actions as plans (M27-20). WEB_DUMP_BACKUP_PLANS=<file>
// writes the bodies for syncplan.py to check.

const ID = "20261214T070233.343067Z-d08d8161";
const listingText = JSON.stringify({
  id: ID,
  entries: [
    { path: "WTF/Config.wtf", kind: "file" },
    { path: "Interface/AddOns/Questie/Questie.toc", kind: "file" },
    { path: "Interface/AddOns/Link", kind: "symlink" },
    { path: "../escape", kind: "file" },
    { path: "WTF/Config.wtf", kind: "file" },
  ],
});

describe("restore", () => {
  const read = readListing(listingText, ID);
  it("lists only the snapshot's own regular files", () => {
    expect(read.ok && read.listing.paths).toEqual([
      "WTF/Config.wtf",
      "Interface/AddOns/Questie/Questie.toc",
    ]);
    expect(read.ok && read.listing.skipped).toBe(3);
  });
  it("refuses a listing of another snapshot, or not a listing", () => {
    expect(
      readListing(listingText, "20261214T070246.534340Z-fbb39228").ok,
    ).toBe(false);
    expect(readListing("nope", ID).ok).toBe(false);
    expect(readListing("[]", ID).ok).toBe(false);
    expect(readListing("{}", ID).ok).toBe(false);
  });
  it("builds a plan only from paths in the listing", () => {
    if (!read.ok) throw new Error("listing");
    const l = read.listing;
    expect(restorePlan(ID, l, null)?.body).toEqual({
      snapshot: ID,
      paths: null,
    });
    expect(restorePlan(ID, l, ["WTF/Config.wtf"])?.body).toEqual({
      snapshot: ID,
      paths: ["WTF/Config.wtf"],
    });
    expect(restorePlan(ID, l, ["WTF/Other.wtf"])).toBeNull();
    expect(restorePlan(ID, l, ["../escape"])).toBeNull();
    expect(restorePlan(ID, l, [])).toBeNull();
    expect(restorePlan(ID, null, ["WTF/Config.wtf"])).toBeNull();
    expect(restorePlan("latest", l, null)).toBeNull();
    expect(
      restorePlan(ID, { ...l, id: "20261214T070246.534340Z-fbb39228" }, [
        "WTF/Config.wtf",
      ]),
    ).toBeNull();
  });
  it("caps the paths at 256", () => {
    const paths = Array.from({ length: 257 }, (_, i) => `WTF/f${i}.txt`);
    const l = { id: ID, paths, skipped: 0 };
    expect(restorePlan(ID, l, paths)).toBeNull();
    expect(restorePlan(ID, l, paths.slice(0, 256))).not.toBeNull();
  });
  it("game paths stay inside the game folder", () => {
    for (const p of ["/etc", "a\\b", "C:x", "a//b", "a/./b", "a/../b", ""])
      expect(isGamePath(p), p).toBe(false);
    expect(isGamePath("WTF/Config.wtf")).toBe(true);
  });
});

describe("take a backup and undo", () => {
  it("backup notes", () => {
    expect(snapCreatePlan("before raid", false)?.body).toEqual({
      message: "before raid",
      screenshots: false,
    });
    expect(snapCreatePlan("profile:x", false)).toBeNull();
    expect(snapCreatePlan("deleted-profile:x", true)).toBeNull();
    expect(snapCreatePlan("x".repeat(201), false)).toBeNull();
    expect(snapCreatePlan("a\u0007b", false)).toBeNull();
  });
  it("undo names a journal record or none", () => {
    expect(undoPlan("202612141230-1a2b3c4d")?.body).toEqual({
      expect: "202612141230-1a2b3c4d",
    });
    expect(undoPlan(null)?.body).toEqual({ expect: null });
    expect(undoPlan("latest")).toBeNull();
  });
  it("every body is one /api/plans reads, and can be dumped for syncplan", () => {
    const plans = [
      snapCreatePlan("n", true),
      undoPlan("202612141230-1a2b3c4d"),
      undoPlan(null),
      restorePlan(ID, null, null),
      restorePlan(ID, { id: ID, paths: ["WTF/Config.wtf"], skipped: 0 }, [
        "WTF/Config.wtf",
      ]),
    ];
    for (const p of plans) {
      if (!p) throw new Error("plan");
      expect(readPlan({ kind: p.kind, body: p.body })).not.toBeNull();
    }
    const out = process.env.WEB_DUMP_BACKUP_PLANS;
    if (out) writeFileSync(out, JSON.stringify(plans));
  });
});

describe("the extra reports", () => {
  it("reads the newest of each kind and drops a body of the wrong shape", () => {
    const got = readExtras([snapVerify, profileList]);
    expect(got.verify?.body.objects_checked).toBe(27);
    expect(got.profiles?.profiles[0]?.name).toBe("constructed");
    const bad = readExtras([
      { ...snapVerify, body: { objects_checked: "x" } },
      { ...profileList, body: { profiles: [1] } },
    ]);
    expect(bad).toEqual({ verify: null, profiles: null });
  });
});
