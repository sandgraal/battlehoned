import { describe, expect, it } from "vitest";

import {
  checkChips,
  crashesView,
  flavorView,
  formatKib,
  addonBackupStem,
  flavorSlug,
  profileSlug,
  REFUSED_UNSAFE,
  formatSize,
  githubPage,
  issuesView,
  localCommand,
  plainTitle,
  runtimeView,
  scanView,
  shellWord,
  updateView,
} from "@/lib/addons";
import { DEMO_REPORTS, DEMO_SYNCED_AT, fromItem, getAddons, groupReports, newestSync, reportKey } from "@/lib/addons-data";
import type { FlavorReports } from "@/lib/addons-types";
import { copySafe, visible } from "@/lib/safetext";

const NOW = new Date("2026-12-14T09:08:07Z");
const flavors = groupReports(DEMO_REPORTS);
const forever = flavors.find((f) => f.flavor === "_forever_");
const beta = flavors.find((f) => f.flavor === "_classic_beta_");
if (!forever || !beta) throw new Error("the fixtures hold _forever_ and _classic_beta_ reports");

function empty(flavor: string): FlavorReports {
  return {
    flavor,
    list: null,
    check: null,
    scan: null,
    crashes: null,
    errors: null,
    usage: null,
    updates: null,
    svList: null,
    orphans: null,
    unreadable: null,
  };
}

describe("the fixture reports", () => {
  it("group into one set per game folder, every report present", () => {
    expect(flavors.map((f) => f.flavor)).toEqual(["_forever_", "_classic_beta_"]);
    for (const f of flavors) {
      for (const kind of ["list", "check", "scan", "crashes", "errors", "usage", "updates", "svList", "orphans", "unreadable"] as const) {
        expect(f[kind], `${f.flavor} ${kind}`).not.toBeNull();
      }
    }
  });

  it("carry no machine path but placeholders", () => {
    const text = JSON.stringify(DEMO_REPORTS);
    expect(text).not.toMatch(/\/Users\/|\/private\/|scratchpad|C:\\\\Users/);
  });

  it("are the demo source's, and a configured site reads nothing without a session", async () => {
    const demo = await getAddons("demo");
    expect(demo).toMatchObject({ kind: "ok", syncedAt: "2026-12-14T12:00:00Z" });
    const env = { NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pk" };
    const nobody = { env, accessToken: () => Promise.resolve(undefined) };
    expect(await getAddons("supabase", nobody)).toEqual({ kind: "signed-out" });
  });
});

describe("reportKey, fromItem and groupReports", () => {
  it("know exactly M26-11's kind names", () => {
    expect(reportKey("addons scan")).toBe("scan");
    expect(reportKey("addons updates")).toBe("updates");
    expect(reportKey("sv list")).toBe("svList");
    expect(reportKey("sv list --orphans")).toBe("orphans");
    expect(reportKey("sv list --unreadable")).toBe("unreadable");
    expect(reportKey("addons-scan")).toBeNull();
    expect(reportKey("char show")).toBeNull();
    expect(reportKey("__proto__")).toBeNull();
    expect(reportKey("constructor")).toBeNull();
  });

  it("read a ReportItem, or a bare body with its kind", () => {
    expect(fromItem({ type: "report", kind: "addons check", synced_at: "2026-12-14T12:00:00Z", body: { a: 1 } })).toEqual({
      kind: "addons check",
      body: { a: 1 },
      syncedAt: "2026-12-14T12:00:00Z",
    });
    expect(fromItem({ a: 1 }, "addons usage")).toEqual({ kind: "addons usage", body: { a: 1 } });
    expect(fromItem({ a: 1 })).toBeNull();
    expect(newestSync([{ kind: "x", body: 1, syncedAt: "2026-12-01T00:00:00Z" }, { kind: "x", body: 1, syncedAt: "bad" }], null)).toBe(
      "2026-12-01T00:00:00Z",
    );
    expect(newestSync([], DEMO_SYNCED_AT)).toBe(DEMO_SYNCED_AT);
  });

  it("leave out a report of no kind or no folder, and a later one replaces an earlier", () => {
    const grouped = groupReports([
      { kind: "addons check", body: { flavor_folder: "_x_", check: { addons: [] } } },
      { kind: "addons check", body: { flavor_folder: "_x_", check: { addons: [], client_interface: 1 } } },
      { kind: "binds list", body: { flavor_folder: "_x_" } },
      { kind: "addons scan", body: { no: "folder" } },
      { kind: "addons scan", body: "not an object" },
    ]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0]?.check?.check?.client_interface).toBe(1);
    expect(grouped[0]?.scan).toBeNull();
  });
});

describe("local commands", () => {
  it("name backups by game folder, so two folders on one page never share a name", () => {
    const one = flavorView(forever, NOW);
    const two = flavorView(beta, NOW);
    const names = [one, two].flatMap((v) => [
      ...v.toolbar.map((a) => a.command),
      ...(v.rows ?? []).flatMap((r) => r.actions.map((a) => a.command)),
    ]).filter((c) => c.includes("profile save")).map((c) => c.split(" -- ")[1]);
    // Questie is in both folders, stamped at the same time.
    expect(names).toContain("addon-forever-Questie-20261214-090807");
    expect(names).toContain("addon-classic_beta-Questie-20261214-090807");
    expect(names).toContain("addons-forever-20261214-090807");
    expect(names).toContain("addons-classic_beta-20261214-090807");
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n?.length).toBeLessThanOrEqual(64);
  });

  it("keep game-folder slugs apart and backup names within 64 characters", () => {
    expect(flavorSlug("_forever_")).toBe("forever");
    expect(flavorSlug("_classic_beta_")).toBe("classic_beta");
    expect(flavorSlug("a b")).not.toBe(flavorSlug("a_b"));
    expect(flavorSlug("_a_")).not.toBe(flavorSlug("a"));
    expect(flavorSlug("x".repeat(40)).length).toBeLessThanOrEqual(16);
    const stem = addonBackupStem("y".repeat(40), "z".repeat(60));
    expect(stem.length + 15).toBeLessThanOrEqual(64);
    expect(addonBackupStem("_f_", "z".repeat(60))).not.toBe(addonBackupStem("_f_", "z".repeat(61)));
  });

  it("quote only what a shell would split or expand", () => {
    expect(shellWord("_forever_")).toBe("_forever_");
    expect(shellWord("--character=1/Sandgraal-Rizzen")).toBe("--character=1/Sandgraal-Rizzen");
    expect(shellWord("90000001#6")).toBe("'90000001#6'");
    expect(shellWord("My Addon")).toBe("'My Addon'");
    expect(shellWord("it's; rm -rf ~")).toBe(`'it'\\''s; rm -rf ~'`);
    expect(shellWord("$(id)")).toBe("'$(id)'");
  });

  it("start with the local tool, and put a name after --", () => {
    expect(localCommand("addons", "update", "--all")).toEqual({
      command: "battlehoned addons update --all",
      powershell: "battlehoned addons update --all",
    });
    expect(localCommand("addons", "pin", "--flavor=_x_", "--", "-y").command).toBe("battlehoned addons pin --flavor=_x_ -- -y");
  });

  it("refuse to offer a command that holds a control or formatting character", () => {
    for (const evil of ["A\u001b[201~\u0015touch /tmp/pwned\n", "x\u0085y", "a\u202eb", "a\u200bb", "a\u2028b", "a\u2029b", "a\u0000b", "a\ufeffb", "a\u0007b", "a\rb", "a\tb"]) {
      expect(copySafe(evil), JSON.stringify(evil)).toBe(false);
      const made = localCommand("addons", "updates", "--", evil);
      expect(made.refused).toBe(REFUSED_UNSAFE);
      expect(copySafe(made.command)).toBe(true);
    }
    expect(localCommand("addons", "updates", "--", "A\u001b[201~").command).toBe(
      "battlehoned addons updates -- 'A⟨U+001B⟩[201~'",
    );
  });

  it("write unsafe characters as the local page does", () => {
    expect(visible("a\u001bb\u202ec\u0085")).toBe("a⟨U+001B⟩b⟨U+202E⟩c⟨U+0085⟩");
    expect(visible("plain é ⚔")).toBe("plain é ⚔");
  });

  it("make collision-free backup names", () => {
    expect(profileSlug("Questie")).toBe("Questie");
    expect(profileSlug("A B")).not.toBe(profileSlug("A_B"));
    expect(profileSlug("A B")).toMatch(/^A_B-[0-9a-f]{6}$/);
    expect(profileSlug("x".repeat(60)).length).toBeLessThanOrEqual(40);
    expect(profileSlug("x".repeat(60))).not.toBe(profileSlug("x".repeat(61)));
  });
});

describe("words and numbers", () => {
  it("write sizes by thousands and memory by 1024", () => {
    expect(formatSize(132)).toBe("132 bytes");
    expect(formatSize(1)).toBe("1 byte");
    expect(formatSize(2455)).toBe("2.5 KB");
    expect(formatSize(958_000)).toBe("958 KB");
    expect(formatSize(12_800_000)).toBe("13 MB");
    expect(formatKib(820)).toBe("820 KiB");
    expect(formatKib(31000)).toBe("30.3 MiB");
  });

  it("strip the game's colour escapes from a title", () => {
    expect(plainTitle("|cffffe00a<|r|cffff7d0aDBM Mod|r|cffffe00a>|r |cff4565ffBrawlers|r")).toBe("<DBM Mod> Brawlers");
  });

  it("link only GitHub pages over https", () => {
    expect(githubPage("https://github.com/Questie/Questie/releases/tag/x")).toBe("https://github.com/Questie/Questie/releases/tag/x");
    expect(githubPage("http://github.com/x")).toBeNull();
    expect(githubPage("https://github.com.evil.example/x")).toBeNull();
    expect(githubPage("javascript:alert(1)")).toBeNull();
    expect(githubPage(42)).toBeNull();
  });
});

describe("the table", () => {
  const view = flavorView(forever, NOW);
  const betaView = flavorView(beta, NOW);
  const row = (v: typeof view, name: string) => {
    const found = v.rows?.find((r) => r.name === name);
    if (!found) throw new Error(`no row ${name}`);
    return found;
  };

  it("has one row per addon the check found, with version, size and date", () => {
    expect(view.rows?.map((r) => r.name)).toEqual(["Auctionator", "Baganator", "BanterBlocker", "Questie"]);
    expect(betaView.rows?.map((r) => r.name)).toEqual(["DBM-Brawlers", "DBM-Challenges", "Questie"]);
    expect(row(view, "Auctionator").version).toBe("346");
    expect(row(view, "Auctionator").size).toBe("2.5 KB");
    expect(row(view, "Auctionator").sizeTitle).toBe("2,455 bytes in 1 file");
    expect(row(view, "Auctionator").changed).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}$/);
    expect(row(betaView, "DBM-Challenges").title).toBe("<DBM Mod> Challenges");
  });

  it("gives the local page's chips, in its order", () => {
    expect(row(view, "Auctionator").chips.map((c) => c.kind)).toEqual(["ok", "flagged"]);
    expect(row(betaView, "DBM-Brawlers").chips.map((c) => c.text)).toEqual([
      "Missing dependency",
      "Made for another version",
      "1 kind of flag",
    ]);
    expect(row(betaView, "Questie").chips.map((c) => c.kind)).toEqual(["ok", "clean", "update"]);
  });

  it("offers the update, a pin, on or off per character, and a stamped backup, each as a command", () => {
    const commands = row(view, "Questie").actions.map((a) => a.command);
    expect(commands).toEqual([
      "battlehoned addons disable --character=1/Sandgraal-Rizzen --flavor=_forever_ -- Questie",
      "battlehoned addons update --flavor=_forever_ -- Questie",
      "battlehoned addons pin --flavor=_forever_ -- Questie",
      "battlehoned profile save --subtree=Interface/AddOns/Questie --flavor=_forever_ -- addon-forever-Questie-20261214-090807",
      "battlehoned profile list",
    ]);
    expect(row(view, "Questie").actions.every((a) => a.refused === undefined)).toBe(true);
    expect(row(view, "Baganator").actions.map((a) => a.command)).toContain(
      "battlehoned addons updates --flavor=_forever_ -- Baganator",
    );
  });

  it("takes an addon's saved settings into its copy, unless their path holds a placeholder", () => {
    const saved = (files: { path: string; addon: string; backup?: boolean }[]) =>
      flavorView(
        {
          ...empty("_x_"),
          check: { flavor_folder: "_x_", check: { client_interface: 1, addons: [{ name: "Pawn", path: "Interface/AddOns/Pawn" }] } },
          svList: { flavor_folder: "_x_", files },
        },
        NOW,
      ).rows?.[0]?.actions.find((a) => a.label === "Save a copy");
    const both = saved([
      { path: "WTF/Account/A/SavedVariables/Pawn.lua", addon: "Pawn" },
      { path: "WTF/Account/A/SavedVariables/Pawn.lua.bak", addon: "Pawn", backup: true },
      { path: "WTF/Account/A/SavedVariables/Other.lua", addon: "Other" },
    ]);
    expect(both?.command).toBe(
      "battlehoned profile save --subtree=Interface/AddOns/Pawn --subtree=WTF/Account/A/SavedVariables/Pawn.lua --flavor=_x_ -- addon-x-Pawn-20261214-090807",
    );
    const held = saved([{ path: "WTF/Account/<ACCOUNT>/SavedVariables/Pawn.lua", addon: "pawn" }]);
    expect(held?.command).not.toContain("<ACCOUNT>");
    expect(held?.note).toContain("1 file under your account folder");
    const none = flavorView(
      { ...empty("_x_"), check: { flavor_folder: "_x_", check: { client_interface: 1, addons: [{ name: "Pawn", path: "Interface/AddOns/Pawn" }] } } },
      NOW,
    ).rows?.[0]?.actions.find((a) => a.label === "Save a copy");
    expect(none?.note).toContain("No sv list report was synced");
  });

  it("has the commands for every addon", () => {
    expect(view.toolbar.map((a) => a.command)).toEqual([
      "battlehoned addons update --all --flavor=_forever_",
      "battlehoned addons updates --all --flavor=_forever_",
      "battlehoned addons scan --flavor=_forever_",
      "battlehoned profile save --preset=addons --flavor=_forever_ -- addons-forever-20261214-090807",
      "battlehoned profile list",
    ]);
  });

  it("says what the scan read and why calls were not checked", () => {
    expect(view.scanSaid).toMatch(/^Scanned: 4 addons, 4 with flags\. Calls were not checked/);
  });

  it.each(["Battlehoned", "WowLab", "wowlab"])("gives the lab-addon (%s) no backup or update", (name) => {
    const lab = flavorView({
      ...empty("_x_"),
      check: {
        flavor_folder: "_x_",
        check: { client_interface: 1, addons: [{ name, path: `Interface/AddOns/${name}` }] },
      },
    });
    expect(lab.rows?.[0]?.lab).toBe(true);
    expect(lab.rows?.[0]?.actions).toEqual([]);
  });

  it("offers no copy of a command built from a hostile folder name, and no option from a dash", () => {
    const hostile = flavorView(
      {
        ...empty("_x_"),
        check: {
          flavor_folder: "_x_",
          check: {
            client_interface: 1,
            addons: [
              { name: "A\u001b[201~\u0015touch /tmp/pwned\n", path: "Interface/AddOns/A", characters: [{ realm_folder: "1", character_folder: "C", enabled: true }] },
              { name: "-y", path: "Interface/AddOns/-y" },
            ],
          },
        },
      },
      NOW,
    );
    const [evil, dash] = hostile.rows ?? [];
    expect(evil?.name).toBe("A⟨U+001B⟩[201~⟨U+0015⟩touch /tmp/pwned⟨U+000A⟩");
    // Every command that names the folder itself; the backup's name is a slug, safe as it is.
    const byName = evil?.actions.filter((a) => a.command.includes("⟨U+")) ?? [];
    expect(evil?.actions.filter((a) => a.refused === undefined).every((a) => copySafe(a.command))).toBe(true);
    expect(byName.length).toBeGreaterThan(0);
    for (const a of byName) {
      expect(a.refused).toBe(REFUSED_UNSAFE);
      expect(copySafe(a.command)).toBe(true);
    }
    expect(dash?.actions.map((a) => a.command)).toContain("battlehoned addons updates --flavor=_x_ -- -y");
    expect(JSON.stringify(hostile)).not.toMatch(/\\u001b|\\u0015/);
  });
});

describe("checkChips", () => {
  it("is Error for a folder the game does not load, and can't-be-checked for an unknown interface", () => {
    expect(checkChips({ name: "X", selection: "no_toc" }, 1).map((c) => c.text)).toEqual(["Error"]);
    expect(
      checkChips(
        { name: "X", selection: "single", counted_tocs: ["X.toc"], tocs: [{ file: "X.toc", interface_status: "none" }] },
        null,
      )[0]?.title,
    ).toBe("battlehoned cannot work out this game's interface version");
  });
});

describe("scanView", () => {
  it("counts kinds, says a data addon's usual flags, and caps the lines", () => {
    const view = scanView(
      {
        name: "Db",
        files_scanned: 3,
        counts: { long_line: 4000, sets_global: 1 },
        flags: [{ kind: "long_line", file: "Data.lua", line: 2, detail: "a line of 90,000 characters" }],
      },
      true,
      "limits",
    );
    expect(view.chip.text).toBe("2 kinds of flag");
    expect(view.chip.title).toContain("very long lines 4,000 (usual in a data or database addon)");
    expect(view.detail?.lines).toEqual([
      "very long lines: Data.lua:2, a line of 90,000 characters (usual in a data or database addon)",
      "and 4,000 more of the same kinds",
    ]);
  });
});

describe("issues", () => {
  const issues = issuesView(beta);
  const group = (id: string) => issues.groups.find((g) => g.id === id);

  it("count the current addons and say what each issue means", () => {
    expect(issues.summary).toBe("1 of 3 addons are current for this game version.");
    for (const g of issues.groups) expect(g.meaning.length).toBeGreaterThan(20);
    expect(issues.groups.map((g) => g.id)).toEqual(["late", "needs", "orphans"]);
    expect(issuesView(forever).groups.map((g) => g.id)).toEqual(["unchecked", "orphans"]);
  });

  it("offer the out-of-date setting and the orphans' removal as commands", () => {
    expect(group("late")?.fixes[0]?.command).toBe(
      "battlehoned cvar set --flavor=_classic_beta_ -- checkAddonVersion 0",
    );
    expect(group("late")?.items[0]?.text).toBe(
      "lists interface 120100, made for another game version; this game is 16001.",
    );
    expect(group("needs")?.items[0]?.text).toBe("needs DBM-Core, which is not installed.");
    expect(group("needs")?.items[0]?.fix?.command).toBe(
      "battlehoned addons install --repo=OWNER/NAME --flavor=_classic_beta_ -- DBM-Core",
    );
    expect(group("orphans")?.fixes[0]?.command).toBe("battlehoned sv remove-orphans --flavor=_classic_beta_");
    const fixes = group("orphans")?.items.flatMap((i) => (i.fix ? [i.fix.command] : []));
    expect(fixes).toContain("battlehoned sv remove-orphans --addon=DBM-Party-Vanilla --flavor=_classic_beta_");
    // One removal per addon, however many files it left.
    expect(new Set(fixes).size).toBe(fixes?.length);
  });

  it("say a report that was not synced", () => {
    const none = issuesView(empty("_x_"));
    expect(none.errors).toHaveLength(3);
    expect(none.summary).toBeNull();
  });

  it("list each missing report with the local command that prints it", () => {
    const missing = flavorView({ ...empty("_x_"), check: forever.check }).missing;
    expect(missing.map((m) => m.kind)).toContain("sv list --orphans");
    expect(missing.find((m) => m.kind === "addons updates")?.command).toBe(
      "battlehoned addons updates --all --flavor=_x_ --json",
    );
  });
});

describe("updates", () => {
  it("show the latest release, linked, and only a difference is available", () => {
    const checks = forever.updates?.checks ?? [];
    const questie = checks.find((c) => c.folders?.includes("Questie"));
    if (!questie) throw new Error("no Questie check");
    const view = updateView(questie, "_forever_");
    expect(view.actions.map((a) => a.command)).toEqual([
      "battlehoned addons update --flavor=_forever_ -- Questie",
      "battlehoned addons pin --flavor=_forever_ -- Questie",
    ]);
    expect(view.available).toBe(true);
    expect(view.latest).toEqual({
      name: "v12.16.0+v1.1.7",
      date: "28 Nov 2026",
      url: "https://github.com/Questie/Questie/releases/tag/bundle/v12.16.0%2Bv1.1.7",
    });
    expect(view.repoUrl).toBe("https://github.com/Questie/Questie");
    const other = checks.find((c) => c.folders?.includes("Auctionator"));
    if (!other) throw new Error("no Auctionator check");
    expect(updateView(other, "_forever_")).toMatchObject({
      available: false,
      words: "GitHub has no public repository by that name",
      actions: [],
    });
  });

  it("never link a repository name that is not owner/name", () => {
    expect(updateView({ folders: ["X"], repo: { repo: "a/b/../../c" }, state: "no_release" }, "_x_").repoUrl).toBeNull();
  });
});

describe("errors, resource use and crashes", () => {
  it("show the errors when the usage report is missing, and the usage when the errors are", () => {
    const noUsage = runtimeView({ ...forever, usage: null });
    expect(noUsage.usageError).toBe("No addons usage report was synced for this game folder.");
    expect(noUsage.errorsError).toBeNull();
    expect(noUsage.groups.map((g) => g.count)).toEqual([6, 2, 1]);
    expect(flavorView({ ...forever, usage: null }, NOW).counts.errors).toBe(9);

    const noErrors = runtimeView({ ...forever, errors: null });
    expect(noErrors.errorsError).toBe("No addons errors report was synced for this game folder.");
    expect(noErrors.usageError).toBeNull();
    expect(noErrors.groups).toEqual([]);
    expect(noErrors.errorsSaid).toBeNull();
    expect(noErrors.usage.map((u) => u.name)).toEqual(["Details", "WeakAuras", "WowLab"]);
    expect(flavorView({ ...forever, errors: null }, NOW).counts.errors).toBe(0);
  });

  it("group the kept errors by addon with where they came from", () => {
    const view = runtimeView(forever);
    expect(view.groups.map((g) => [g.name, g.count])).toEqual([
      ["WeakAuras", 6],
      ["Details", 2],
      ["No addon folder named in the message or stack", 1],
    ]);
    expect(view.groups[0]?.errors[0]).toMatchObject({ count: 5, where: "WeakAuras.lua:123" });
    expect(view.groups[0]?.errors[0]?.stack).toContain("[C]: ?");
    expect(view.groups[1]?.errors[0]?.seen).toContain("cut to Battlehoned's limit");
  });

  it("rank the heaviest addons with their share for the bar", () => {
    const view = runtimeView(forever);
    expect(view.usage.map((u) => [u.name, u.memory, u.cpu])).toEqual([
      ["Details", "30.3 MiB", "30 ms a minute"],
      ["WeakAuras", "23.4 MiB", "120 ms a minute"],
      ["WowLab", "820 KiB", "1 ms a minute"],
    ]);
    expect(view.usage[0]?.share).toBe(1);
    expect(view.usageSaid).toMatch(/^3 samples on 1\/Sandgraal-Rizzen, to /);
  });

  it("say when nothing was kept yet", () => {
    const view = runtimeView(beta);
    expect(view.groups).toEqual([]);
    expect(view.errorsSaid).toMatch(/^No character's saved data holds addon errors yet/);
    expect(view.usageSaid).toMatch(/^No samples kept/);
  });

  it("list the crash reports newest first, and say a missing Errors folder", () => {
    const view = crashesView(beta);
    expect(view.items.map((c) => c.when)).toEqual(["2026-11-20 11:50:20", "2026-11-20 11:17:07"]);
    expect(view.items[0]?.what).toBe("SIGTERM [HANG]: Terminated, process 43169");
    expect(crashesView(forever).said).toBe("No Errors folder. A crash may not always leave a report here.");
    expect(crashesView(empty("_x_")).error).toBe(true);
  });
});

describe("a hostile or broken report", () => {
  it("is read field by field, never trusted", () => {
    const broken = {
      ...empty("_x_"),
      check: {
        flavor_folder: "_x_",
        check: {
          client_interface: "16001",
          addons: [null, 3, { name: 7, path: "x" }, { name: "Ok\u0007", path: "Interface/AddOns/Ok", tocs: "no" }],
        },
      },
      scan: { flavor_folder: "_x_", scan: { addons: "nope" } },
      updates: { flavor_folder: "_x_", checks: [{ folders: ["Ok"], state: "differs", latest: { page_url: "javascript:x" } }] },
    } as unknown as FlavorReports;
    const view = flavorView(broken);
    expect(view.rows?.map((r) => r.name)).toEqual(["Ok⟨U+0007⟩"]);
    expect(view.clientInterface).toBeNull();
    expect(view.updates?.[0]?.latest?.url).toBeNull();
  });
});
