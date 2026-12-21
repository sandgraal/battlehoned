import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import advise from "../../fixtures/reports/char-advise.json";
import simExport from "../../fixtures/reports/char-sim-export.json";
import { AssistantSlot } from "@/components/character/slots/Assistant";
import { ProposalResult } from "@/components/character/slots/ProposalDrop";
import { SimsSlot } from "@/components/character/slots/Sims";
import {
  applyWords,
  isAdvise,
  isSimExport,
  MAX_PROPOSAL_BYTES,
  readProposal,
  readProposalFile,
  reportCharacter,
  WOWSIMS_ORIGIN,
  wowsimsUrl,
} from "@/lib/assistant";
import { queuePlan, type PlansClient } from "@/lib/plans";

// The sims and assistant panels (M27-13). The character page's demo rows are
// the committed `fixtures/reports/`; the proposals are constructed text.

const SPEC = "1/Sandgraal-Rizzen";
const fixture = (name: string) => readFileSync(new URL(`../../fixtures/proposal/${name}`, import.meta.url), "utf8");
const ON = { kind: "on" as const, url: "https://example.supabase.co", publishableKey: "sb_publishable_test", accessToken: "t" };

const BAD = `character = "Other-Realm"
extra = 1

[[change]]
op = "bind"
key = "q"
command = "do it"

[[change]]
op = "unbind"
key = "E"
command = "X"

[[change]]
op = "run"

[[change]]
op = "macro add"
scope = "guild"
name = "A"
body = "/cast Fear"

[[change]]
op = "macro set"
scope = "account"
id = "not-hex"
body = 3

[[change]]
op = "patch"
addon = "X"

[[change]]
op = "unbind"
key = "R"

[[change]]
op = "bind"
key = "R"
command = "JUMP"
`;

describe("a proposal file", () => {
  it.each(["swap-keys.toml", "everything.toml", "macros.toml", "coach-fixes.toml"])("%s queues", (name) => {
    const read = readProposal(fixture(name), SPEC);
    expect(read.ok ? [] : read.problems).toEqual([]);
    expect(read.ok && read.plan?.kind).toBe("proposal");
  });

  it("shows every problem of a bad one", () => {
    const read = readProposal(BAD, SPEC);
    const problems = read.ok ? [] : read.problems;
    for (const words of [
      "extra is not part of a proposal",
      "It is for Other-Realm",
      "Change 1: q is not a key name",
      "Change 2 (unbind): command is not one of its fields",
      "Change 3: op must be one of",
      "Change 4 (macro add): scope must be account or character",
      "Change 5 (macro set): body must be text",
      "Change 5 (macro set): id is not a macro id",
      "Change 6: an addon patch cannot be queued",
      "Change 8: the key R is changed twice",
    ]) {
      expect(problems.join("\n")).toContain(words);
    }
  });

  it("numbers the checker's problems by the change's place in the file", () => {
    const read = readProposal(
      'character = "Sandgraal-Rizzen"\n[[change]]\nop = "nope"\n[[change]]\nop = "bind"\nkey = "q"\ncommand = "JUMP"\n',
      SPEC,
    );
    expect(read.ok ? "" : read.problems[1]).toMatch(/^Change 2: q /);
  });

  it.each([
    ["not TOML", "character = ", /line 1/],
    ["no changes", 'character = "Sandgraal-Rizzen"', /no \[\[change\]\]/],
    ["no character", '[[change]]\nop = "unbind"\nkey = "Q"', /does not name its character/],
    ["too many", `character = "Sandgraal-Rizzen"\n${'[[change]]\nop = "unbind"\nkey = "Q"\n'.repeat(501)}`, /more than 500/],
  ])("refuses %s", (_, text, words) => {
    const read = readProposal(text, SPEC);
    expect(read.ok ? "" : read.problems.join("\n")).toMatch(words);
  });

  it("refuses a file too large or not UTF-8, unread", async () => {
    const big = await readProposalFile(new Blob([new Uint8Array(MAX_PROPOSAL_BYTES + 1)]), SPEC);
    expect(big.ok ? "" : big.problems[0]).toContain("1 MiB");
    const binary = await readProposalFile(new Blob([new Uint8Array([0xff, 0xfe, 0x00])]), SPEC);
    expect(binary.ok ? "" : binary.problems[0]).toContain("UTF-8");
  });

  it("with no synced character is checked, not queued", () => {
    const read = readProposal(fixture("swap-keys.toml"), null);
    expect(read.ok && read.plan).toBeNull();
    expect(reportCharacter(undefined, "nonsense", SPEC)).toBe(SPEC);
    expect(reportCharacter(null, undefined)).toBeNull();
  });

  it("queues its changes as the player's own plan", async () => {
    const read = readProposal(fixture("swap-keys.toml"), SPEC);
    if (!read.ok || !read.plan) throw new Error("no plan");
    const rows: unknown[] = [];
    const client: PlansClient = {
      from: () => ({
        insert: (row) => {
          rows.push(row);
          return { select: () => ({ single: () => Promise.resolve({ data: { id: "1", expires_at: "x" }, error: null }) }) };
        },
      }),
    };
    expect((await queuePlan(client, read.plan)).kind).toBe("queued");
    expect(rows).toEqual([
      {
        kind: "proposal",
        body: {
          character: SPEC,
          changes: [
            { op: "bind", key: "Q", command: "MULTIACTIONBAR1BUTTON3" },
            { op: "bind", key: "E", command: "MULTIACTIONBAR1BUTTON1" },
          ],
        },
      },
    ]);
  });

  it("shows the button with a session, and the command always", () => {
    const read = readProposal(fixture("swap-keys.toml"), SPEC);
    const html = (setup: typeof ON | { kind: "off" }) =>
      renderToStaticMarkup(<ProposalResult read={read} fileName="swap.toml" spec={SPEC} setup={setup} />);
    expect(html(ON)).toContain('data-testid="apply-on-pc"');
    expect(html({ kind: "off" })).not.toContain('data-testid="apply-on-pc"');
    expect(html({ kind: "off" })).toContain("uv run wowlab binds coach --apply swap.toml --character 1/Sandgraal-Rizzen");
  });

  it("names the command by what changes, and never reads a file name as an option", () => {
    expect(applyWords([{ op: "macro add", scope: "account", name: "A", body: "" }], "-x.toml", null)).toEqual([
      "uv", "run", "wowlab",
      "macros",
      "fix",
      "--apply",
      "./-x.toml",
    ]);
  });
});

describe("the synced reports", () => {
  it("take the committed fixtures and refuse other shapes", () => {
    expect(isSimExport(simExport.body)).toBe(true);
    expect(isAdvise(advise.body)).toBe(true);
    expect(isSimExport({ ...simExport.body, link: null })).toBe(false);
    expect(isAdvise({ ...advise.body, text: 1 })).toBe(false);
  });

  it("only links to WoWSims' own origin, which the local tool names", () => {
    const toml = readFileSync(new URL("../../../lab/core/src/wowlab_core/link_sites.toml", import.meta.url), "utf8");
    expect(toml).toContain(`[sites.wowsims]\nname = "WoWSims"\norigin = "${WOWSIMS_ORIGIN}"`);
    expect(wowsimsUrl(simExport.body.link.url)).toBe(simExport.body.link.url);
    for (const bad of ["javascript:alert(1)", "http://www.wowsims.com/", "https://www.wowsims.com.evil.test/", null]) {
      expect(wowsimsUrl(bad)).toBeNull();
    }
  });

  it("draw the two panels in demo mode, and nothing for no character", async () => {
    const sims = renderToStaticMarkup(await SimsSlot({ characterId: "sandgraal-rizzen" }));
    expect(sims).toContain('data-testid="sim-open"');
    expect(sims).toContain("Copy for WoWSims");
    const assistant = renderToStaticMarkup(await AssistantSlot({ characterId: "sandgraal-rizzen" }));
    expect(assistant).toContain('data-testid="advise-copy"');
    expect(assistant).not.toMatch(/type="text"/);
    expect(await SimsSlot({ characterId: "nobody" })).toBeNull();
    expect(await AssistantSlot({ characterId: "nobody" })).toBeNull();
  });
});
