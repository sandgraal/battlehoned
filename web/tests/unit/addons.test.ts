import { describe, expect, it } from "vitest";

import {
  checkChips,
  crashesView,
  flavorView,
  formatKib,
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
import { DEMO_REPORTS, getAddons, groupReports, reportKind } from "@/lib/addons-data";
import type { FlavorReports } from "@/lib/addons-types";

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
    orphans: null,
    unreadable: null,
  };
}

describe("the fixture reports", () => {
  it("group into one set per game folder, every report present", () => {
    expect(flavors.map((f) => f.flavor)).toEqual(["_forever_", "_classic_beta_"]);
    for (const f of flavors) {
      for (const kind of ["list", "check", "scan", "crashes", "errors", "usage", "updates", "orphans", "unreadable"] as const) {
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
    expect(demo.kind).toBe("ok");
    expect(await getAddons("supabase")).toEqual({ kind: "signed-out" });
  });
});

describe("reportKind and groupReports", () => {
  it("know the kinds by their command names", () => {
    expect(reportKind("addons-scan")).toBe("scan");
    expect(reportKind("addons errors")).toBe("errors");
    expect(reportKind("sv list orphans")).toBe("orphans");
    expect(reportKind("char show")).toBeNull();
  });

  it("leave out a report of no kind or no folder, and a later one replaces an earlier", () => {
    const grouped = groupReports([
      { kind: "check", body: { flavor_folder: "_x_", check: { addons: [] } } },
      { kind: "check", body: { flavor_folder: "_x_", check: { addons: [], client_interface: 1 } } },
      { kind: "binds", body: { flavor_folder: "_x_" } },
      { kind: "scan", body: { no: "folder" } },
      { kind: "scan", body: "not an object" },
    ]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0]?.check?.check?.client_interface).toBe(1);
    expect(grouped[0]?.scan).toBeNull();
  });
});

describe("local commands", () => {
  it("quote only what a shell would split or expand", () => {
    expect(shellWord("_forever_")).toBe("_forever_");
    expect(shellWord("1/Sandgraal-Rizzen")).toBe("1/Sandgraal-Rizzen");
    expect(shellWord("90000001#6")).toBe("'90000001#6'");
    expect(shellWord("My Addon")).toBe("'My Addon'");
    expect(shellWord("it's; rm -rf ~")).toBe(`'it'\\''s; rm -rf ~'`);
    expect(shellWord("$(id)")).toBe("'$(id)'");
  });

  it("start with the local tool", () => {
    expect(localCommand("addons", "update", "--all")).toBe("uv run wowlab addons update --all");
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
  const view = flavorView(forever);
  const row = (name: string) => {
    const found = view.rows?.find((r) => r.name === name);
    if (!found) throw new Error(`no row ${name}`);
    return found;
  };

  it("has one row per addon the check found, with version, size and date", () => {
    expect(view.rows?.map((r) => r.name)).toEqual([
      "Auctionator",
      "Baganator",
      "BanterBlocker",
      "DBM-Brawlers",
      "DBM-Challenges",
      "Questie",
    ]);
    expect(row("Auctionator").version).toBe("346");
    expect(row("Auctionator").size).toBe("2.5 KB");
    expect(row("Auctionator").sizeTitle).toBe("2,455 bytes in 1 file");
    expect(row("Auctionator").changed).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}$/);
    expect(row("DBM-Challenges").title).toBe("<DBM Mod> Challenges");
  });

  it("gives the local page's chips, in its order", () => {
    expect(row("Auctionator").chips.map((c) => c.kind)).toEqual(["ok", "flagged"]);
    expect(row("DBM-Brawlers").chips.map((c) => c.text)).toEqual([
      "Missing dependency",
      "Made for another version",
      "1 kind of flag",
    ]);
    expect(row("Questie").chips.map((c) => c.kind)).toEqual(["ok", "clean", "update"]);
  });

  it("offers the update, a pin, on or off per character, and a backup, each as a command", () => {
    const commands = row("Questie").actions.map((a) => a.command);
    expect(commands).toContain("uv run wowlab addons update Questie --flavor _forever_");
    expect(commands).toContain("uv run wowlab addons pin Questie --flavor _forever_");
    expect(commands).toContain(
      "uv run wowlab addons disable Questie --character 1/Sandgraal-Rizzen --flavor _forever_",
    );
    expect(commands).toContain(
      "uv run wowlab profile save addon-Questie --subtree Interface/AddOns/Questie --flavor _forever_",
    );
    expect(commands).toContain("uv run wowlab profile apply addon-Questie");
    // No update found: it is asked about, not updated.
    expect(row("Baganator").actions.map((a) => a.command)).toContain(
      "uv run wowlab addons updates Baganator --flavor _forever_",
    );
  });

  it("has the commands for every addon", () => {
    expect(view.toolbar.map((a) => a.command)).toEqual([
      "uv run wowlab addons update --all --flavor _forever_",
      "uv run wowlab addons updates --all --flavor _forever_",
      "uv run wowlab addons scan --flavor _forever_",
      "uv run wowlab profile save addons-backup --preset addons --flavor _forever_",
      "uv run wowlab profile apply addons-backup",
    ]);
  });

  it("says what the scan read and why calls were not checked", () => {
    expect(view.scanSaid).toMatch(/^Scanned: 6 addons, 5 with flags\. Calls were not checked/);
  });

  it("gives the lab-addon no backup or update", () => {
    const lab = flavorView({
      ...empty("_x_"),
      check: {
        flavor_folder: "_x_",
        check: { client_interface: 1, addons: [{ name: "WowLab", path: "Interface/AddOns/WowLab" }] },
      },
    });
    expect(lab.rows?.[0]?.lab).toBe(true);
    expect(lab.rows?.[0]?.actions).toEqual([]);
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
    ).toBe("wowlab cannot work out this game's interface version");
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
  const issues = issuesView(forever);
  const group = (id: string) => issues.groups.find((g) => g.id === id);

  it("count the current addons and say what each issue means", () => {
    expect(issues.summary).toBe("4 of 6 addons are current for this game version.");
    for (const g of issues.groups) expect(g.meaning.length).toBeGreaterThan(20);
    expect(issues.groups.map((g) => g.id)).toEqual(["late", "needs", "orphans"]);
  });

  it("offer the out-of-date setting and the orphans' removal as commands", () => {
    expect(group("late")?.fixes[0]?.command).toBe(
      "uv run wowlab cvar set checkAddonVersion 0 --flavor _forever_",
    );
    expect(group("late")?.items[0]?.text).toBe(
      "lists interface 120100, made for another game version; this game is 16001.",
    );
    expect(group("needs")?.items[0]?.text).toBe("needs DBM-Core, which is not installed.");
    expect(group("orphans")?.fixes[0]?.command).toBe("uv run wowlab sv remove-orphans --flavor _forever_");
    const fixes = group("orphans")?.items.flatMap((i) => (i.fix ? [i.fix.command] : []));
    expect(fixes).toContain("uv run wowlab sv remove-orphans --addon GodMacro --flavor _forever_");
    // One removal per addon, however many files it left.
    expect(new Set(fixes).size).toBe(fixes?.length);
  });

  it("say a report that was not synced", () => {
    const none = issuesView(empty("_x_"));
    expect(none.errors).toHaveLength(3);
    expect(none.summary).toBeNull();
  });
});

describe("updates", () => {
  it("show the latest release, linked, and only a difference is available", () => {
    const checks = forever.updates?.checks ?? [];
    const questie = checks.find((c) => c.folders?.includes("Questie"));
    if (!questie) throw new Error("no Questie check");
    const view = updateView(questie, "_forever_");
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
  it("group the kept errors by addon with where they came from", () => {
    const view = runtimeView(forever);
    expect(view.groups.map((g) => [g.name, g.count])).toEqual([
      ["WeakAuras", 6],
      ["Details", 2],
      ["No addon folder named in the message or stack", 1],
    ]);
    expect(view.groups[0]?.errors[0]).toMatchObject({ count: 5, where: "WeakAuras.lua:123" });
    expect(view.groups[0]?.errors[0]?.stack).toContain("[C]: ?");
    expect(view.groups[1]?.errors[0]?.seen).toContain("cut to WowLab's limit");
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
    const view = crashesView(forever);
    expect(view.items.map((c) => c.when)).toEqual(["2026-11-20 11:50:20", "2026-11-20 11:17:07"]);
    expect(view.items[0]?.what).toBe("SIGTERM [HANG]: Terminated, process 43169");
    expect(crashesView(beta).said).toBe("No Errors folder. A crash may not always leave a report here.");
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
    expect(view.rows?.map((r) => r.name)).toEqual(["Ok"]);
    expect(view.clientInterface).toBeNull();
    expect(view.updates?.[0]?.latest?.url).toBeNull();
  });
});
