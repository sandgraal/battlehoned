import { describe, expect, it } from "vitest";

import m11Doctor from "../../fixtures/reports/doctor.json";
import m11Market from "../../fixtures/reports/market-history.json";
import m11State from "../../fixtures/reports/state-plan.json";
import m11Trends from "../../fixtures/reports/log-practice-trends.json";
import hostileSnap from "../../fixtures/practice/hostile/snap-list.json";
import marketRow from "../../fixtures/practice/sandbox/market-history.json";
import snapRow from "../../fixtures/practice/sandbox/snap-list.json";
import stateRow from "../../fixtures/practice/sandbox/state-plan.json";
import trendsRow from "../../fixtures/practice/sandbox/log-practice-trends.json";
import { REPORT_SCHEMA_VERSIONS } from "@/generated/reports";
import {
  backupsView,
  driftLine,
  foldName,
  formatBytes,
  marketView,
  metricShown,
  money,
  sessionValue,
  shellWord,
  snapCommand,
  stateView,
  trendsView,
} from "@/lib/practice";
import {
  collectPracticeReports,
  demoPractice,
  getCharacterPractice,
  getPlayerPractice,
  PRACTICE_KINDS,
  readPracticeReport,
  type PracticeKind,
} from "@/lib/practice-reports";
import { copySafe } from "@/lib/safetext";

function body<K extends PracticeKind>(kind: K, row: { body: unknown }) {
  const b = readPracticeReport(kind, row.body);
  if (!b) throw new Error(`${kind}: the fixture must have its kind's shape`);
  return b;
}

describe("the fixtures", () => {
  it("are M26-11 rows with the generated schema version of their kind", () => {
    for (const row of [trendsRow, marketRow, stateRow, snapRow]) {
      expect(row.type).toBe("report");
      expect(PRACTICE_KINDS).toContain(row.kind);
      expect(row.schema_version).toBe(REPORT_SCHEMA_VERSIONS[row.kind as PracticeKind]);
      expect(readPracticeReport(row.kind as PracticeKind, row.body)).not.toBeNull();
    }
  });

  it("hold no machine path and no account folder", () => {
    const text = JSON.stringify([trendsRow, marketRow, stateRow, snapRow]);
    expect(text).not.toMatch(/\/(Users|private|Volumes|home)\//);
    expect(text).not.toContain("LABACCOUNTA");
  });
});

describe("collectPracticeReports", () => {
  it("keeps the newest row of each kind and lists a misshapen one as unreadable", () => {
    const older = { ...trendsRow, synced_at: "2026-12-01T00:00:00Z", body: { ...trendsRow.body, rows: [] } };
    const bad = { ...stateRow, body: { files: "nope" } };
    const got = collectPracticeReports([older, trendsRow, bad, { kind: "crew list", synced_at: "2026-12-14T00:00:00Z" }, null]);
    expect(got.reports["log practice-trends"]?.body.rows).toHaveLength(4);
    expect(got.unreadable).toEqual(["state plan"]);
    expect(Object.keys(got.reports)).toEqual(["log practice-trends"]);
  });

  it("drops a row whose synced_at is not a date", () => {
    expect(collectPracticeReports([{ ...snapRow, synced_at: "yesterday" }]).reports).toEqual({});
  });
});

describe("where the rows come from", () => {
  it("reads nothing without a session when Supabase is configured", async () => {
    const env = { NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pk" };
    const nobody = { accessToken: () => Promise.resolve(undefined) };
    expect(await getCharacterPractice("sandgraal-rizzen", env, nobody)).toEqual({ kind: "signed-out" });
    expect(await getPlayerPractice(env, nobody)).toEqual({ kind: "signed-out" });
  });

  it("refuses an id that is not one, and an unknown demo id", async () => {
    expect(await getCharacterPractice("../etc", {})).toEqual({ kind: "not-found" });
    expect(demoPractice("nobody")).toEqual({ kind: "not-found" });
  });

  it("lists the damaged demo's bodies as unreadable", () => {
    const r = demoPractice("constructed-damaged");
    expect(r.kind === "ok" && r.unreadable.sort()).toEqual(["log practice-trends", "state plan"]);
  });
});

describe("trendsView", () => {
  const view = trendsView(body("log practice-trends", trendsRow));

  it("lists every kept session, oldest first, with its goals met", () => {
    expect(view.sessions.map((s) => s.label)).toEqual(["dummy warm-up", "open world", "opener only", "duel finish"]);
    expect(view.sessions.map((s) => s.met)).toEqual(["2 of 3", "1 of 3", "2 of 3", "2 of 3"]);
    expect(view.anyAssumed).toBe(true);
  });

  it("draws one chart per goal, with its target, and none twice", () => {
    expect(view.charts.map((c) => c.title)).toEqual([
      "Busy casting or on the global cooldown",
      "Damage a second",
      "Longest pause",
    ]);
    const busy = view.charts[0];
    expect(busy?.goal).toBe(0.6);
    expect(busy?.top).toBe(1);
    expect(busy?.shown).toEqual(["61%", "35%", "59%", "45%"]);
    expect(busy?.summary).toBe(
      "Busy casting or on the global cooldown over 4 sessions: 61% first, 45% last; goal at least 60%.",
    );
    const pause = view.charts[2];
    expect(pause?.direction).toBe("at_most");
    expect(pause?.goalShown).toBe("5.0 s");
  });

  it("grades each goal on the newest session", () => {
    expect(view.goals.map((g) => g.latest)).toEqual([false, true, true]);
    expect(view.goals[0]?.words).toBe("Busy casting or on the global cooldown: at least 60%");
  });

  it("still opens on the two numbers the local chart does when there are no goals", () => {
    const b = body("log practice-trends", trendsRow);
    const v = trendsView({ ...b, goals: [], goal_words: [], rows: b.rows.map((r) => ({ ...r, grades: [], met: 0 })) });
    expect(v.charts.map((c) => c.goal)).toEqual([null, null]);
    expect(v.sessions[0]?.met).toBe("no goals");
  });

  it("is empty for M26-11's report, which keeps no session", () => {
    const v = trendsView(body("log practice-trends", m11Trends));
    expect(v.sessions).toEqual([]);
    expect(v.charts).toEqual([]);
  });

  it("reads a goal's number as practice-trends grades it", () => {
    const n = { dps: 3, spells: [{ name: "Shoot", value: 4 }], debuffs: [], buffs: [{ name: "Demon Armor", value: 0.5 }] };
    expect(sessionValue(n, "casts", "Shoot")).toBe(4);
    expect(sessionValue(n, "uptime", "Demon Armor")).toBe(0.5);
    expect(sessionValue(n, "uptime", null)).toBeNull();
    expect(sessionValue("x", "dps", null)).toBeNull();
    expect(metricShown("share", 0.6049)).toBe("60%");
  });

  it("matches a goal's spell without regard to case, as practice-trends grades it", () => {
    const n = {
      spells: [{ name: "Shoot", value: 4 }],
      cooldowns: [{ name: "Death Coil", value: 0.5 }],
      debuffs: [{ name: "Corruption", value: 0.38 }],
      buffs: [{ name: "Demon Armor", value: 0.54 }],
    };
    expect(sessionValue(n, "casts", "shoot")).toBe(4);
    expect(sessionValue(n, "casts", "SHOOT")).toBe(4);
    expect(sessionValue(n, "cooldown-use", "death coil")).toBe(0.5);
    expect(sessionValue(n, "uptime", "corruption")).toBe(0.38);
    expect(sessionValue(n, "uptime", "DEMON ARMOR")).toBe(0.54);
    expect(foldName("Straße")).toBe(foldName("STRASSE"));
    // Shown as typed, graded on the newest session's goal of either case.
    const b = body("log practice-trends", trendsRow);
    const goal = { metric: "casts" as const, spell: "shoot", target: 1, set_at: "2026-12-14T00:00:00Z" };
    const goals = [goal];
    const rows = b.rows.map((r) => ({
      ...r,
      grades: [{ goal: { ...goal, spell: "Shoot" }, direction: "at_least" as const, value: 4, met: true, source: null, words: "w" }],
    }));
    const v = trendsView({ ...b, goals, goal_words: ["Casts of shoot"], rows });
    expect(v.charts[0]?.title).toContain(": shoot");
    expect(v.goals[0]?.latest).toBe(true);
    expect(metricShown("rate", null)).toBe("not in this session");
  });
});

describe("marketView", () => {
  const view = marketView(body("market history", marketRow));

  it("lists the sudden moves, with the usual low beside the day's", () => {
    expect(view.moves.map((m) => [m.item, m.move, m.low, m.usual])).toEqual([
      ["item 2592", "down", "1s 80c", "4s 14c"],
      ["item 2589", "up", "2s 60c", "1s 23c"],
      ["item 4235", "up", "41s", "26s 90c"],
    ]);
  });

  it("gives each item its points for a sparkline, and its days newest first", () => {
    const item = view.books[0]?.items[0];
    expect(item?.points).toHaveLength(15);
    expect(item?.points.at(-1)?.move).toBe("down");
    expect(item?.days[0]?.date).toBe("2026-12-14");
    expect(item?.summary).toBe("item 2592, lowest price over 15 days: 4s 10c first, 1s 80c last, a sudden move down on the newest day.");
    expect(view.books[0]?.caption).toBe("5 items, 3 sudden moves on the newest day, newest day 2026-12-14");
  });

  it("writes copper by the command line's rule", () => {
    expect(money(12_345_605)).toBe("1,234g 56s 5c");
    expect(money(40000)).toBe("4g");
    expect(money(0)).toBe("0c");
    expect(money(-1)).toBe("not recorded");
    expect(money("12")).toBe("not recorded");
  });

  it("is empty for M26-11's report", () => {
    expect(marketView(body("market history", m11Market)).books).toEqual([]);
  });
});

describe("stateView", () => {
  const view = stateView(body("state plan", stateRow));

  it("counts the drifted settings and lists each in words, by section", () => {
    expect(view.title).toBe("Settings check: 5 settings differ");
    expect(view.tone).toBe("warn");
    const f = view.files[0];
    expect(f?.who).toBe("Sandgraal-Rizzen");
    expect(f?.sections.map((s) => s.title)).toEqual([
      "CVars",
      "Character key bindings",
      "Addons",
      "Character macros",
    ]);
    expect(f?.sections[0]?.lines).toEqual(["CVar giQuality is “1”, the file wants “3”"]);
    expect(f?.sections[3]?.lines).toEqual(["macro “#showtooltip Summon Succubus” (010000000000001D): its text differs"]);
  });

  it("says when no file is kept yet", () => {
    expect(stateView(body("state plan", m11State)).title).toBe("Settings check: nothing saved to compare with yet");
  });

  it("words a missing line and a macro not in the game", () => {
    expect(driftLine({ section: "cvars", name: "x", want: "1", have: null })).toBe(
      "CVar x has no line (set elsewhere or the game's default), the file wants “1”",
    );
    expect(driftLine({ section: "character_macros", name: "01", field: null, want: "a", label: "" })).toBe(
      "macro 01 is not in the game",
    );
  });

  it("says a file was not compared, and a match", () => {
    const b = body("state plan", stateRow);
    const first = b.files[0];
    if (!first) throw new Error("the fixture has a file");
    const ok = stateView({ ...b, files: [{ ...first, drift: [] }] });
    expect(ok.title).toBe("Settings check: your settings match");
    expect(ok.tone).toBe("ok");
    const failed = stateView({ ...b, files: [{ ...first, error: "unreadable", drift: [] }] });
    expect(failed.title).toBe("Settings check: your settings could not be compared");
    expect(failed.detail).toContain("1 saved settings file could not be compared.");
  });
});

describe("backupsView", () => {
  const view = backupsView(body("snap list", snapRow), body("doctor", m11Doctor));

  it("lists the snapshots newest first, each with its restore command", () => {
    expect(view.snapshots.map((s) => s.label)).toEqual(["", "after the arena layout", "before the keybind layout"]);
    expect(view.snapshots[2]?.restore).toBe("battlehoned snap restore -- 20261214T070233.343067Z-d08d8161");
    expect(view.snapshots[2]?.show).toBe("battlehoned snap show -- 20261214T070233.343067Z-d08d8161");
    expect(view.snapshots[2]?.size).toBe("173 KB");
    expect(view.store?.transactions).toBe("0 changes");
    expect(view.store?.last).toBeNull();
  });

  it("ends the options before every id, and quotes one a shell would split", () => {
    const hostile = backupsView(body("snap list", hostileSnap), null);
    const cmds = hostile.snapshots.map((s) => s.restore);
    for (const c of cmds) expect(c.startsWith("battlehoned snap restore -- ")).toBe(true);
    expect(cmds).toContain("battlehoned snap restore -- --yes");
    expect(cmds).toContain("battlehoned snap restore -- '20261214T070246.534340Z-fbb39228 --root /tmp/x'");
    // An id holding a control or format character is shown as a code and never copied.
    const unsafe = hostile.snapshots.find((s) => s.label === "unsafe id");
    expect(unsafe && copySafe(unsafe.restore)).toBe(false);
    expect(unsafe?.restoreShown).toContain("⟨U+202E⟩");
    expect(hostile.damaged[0]?.reason).toContain("⟨U+0007⟩");
  });

  it("quotes by the shell's rule", () => {
    expect(shellWord("abc-1.2:Z")).toBe("abc-1.2:Z");
    expect(shellWord("it's")).toBe("'it'\\''s'");
    expect(snapCommand("restore", "a b")).toBe("battlehoned snap restore -- 'a b'");
    expect(formatBytes(512)).toBe("512 bytes");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.0 MB");
  });
});
