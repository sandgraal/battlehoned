// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { compile, decode, encode } from "@gse/core";
import type { Sequence, Version } from "@gse/core";

import { BlockEditor } from "./BlockEditor";

afterEach(cleanup);

function renderEditor(options: {
  body: Sequence | null;
  name?: string;
  save?: (body: Sequence) => Promise<void>;
}) {
  const save = options.save ?? vi.fn(async () => {});
  const load = vi.fn(async () => options.body);
  render(
    <BlockEditor
      creationName={options.name ?? "Ret single-target"}
      load={load}
      save={save}
      onClose={() => {}}
    />,
  );
  return { save };
}

/** Add a block of `type` at the top level of the active version. */
async function addTopLevelBlock(user: ReturnType<typeof userEvent.setup>, type: string) {
  const kindSelects = screen.getAllByTestId("add-block-type");
  const addButtons = screen.getAllByTestId("add-block");
  await user.selectOptions(kindSelects[0]!, type);
  await user.click(addButtons[0]!);
}

const spellVersion = (n: number): Version => ({
  Label: "Default",
  Actions: Array.from({ length: n }, (_, i) => ({
    Type: "Action" as const,
    type: "spell" as const,
    spell: i + 1,
  })),
});

describe("BlockEditor", () => {
  it("seeds an empty sequence and renders and edits each block type", async () => {
    const user = userEvent.setup();
    renderEditor({ body: null });
    // A brand-new creation starts with the empty-blocks prompt.
    await screen.findByText(/No blocks yet/i);

    for (const type of ["Action", "Repeat", "Pause", "Loop", "If", "Embed"]) {
      await addTopLevelBlock(user, type);
    }
    const cards = await screen.findAllByTestId("block-card");
    const types = cards.map((c) => c.getAttribute("data-block-type"));
    expect(types).toEqual(["Action", "Repeat", "Pause", "Loop", "If", "Embed"]);

    // Edit the Action block's payload — the field is live and controlled.
    const actionCard = cards[0]!;
    const payload = within(actionCard).getByTestId("action-payload");
    await user.clear(payload);
    await user.type(payload, "12345");
    expect(payload).toHaveValue("12345");
  });

  it("offers a step function on a Loop but never on an If (GSE ignores it there)", async () => {
    renderEditor({
      body: {
        MetaData: { Name: "T" },
        Versions: {
          1: {
            Label: "Default",
            Actions: [
              { Type: "Loop", Repeat: 1, StepFunction: "Sequential" },
              { Type: "If", Variable: "", 1: [] },
            ],
          },
        },
      },
    });
    const cards = await screen.findAllByTestId("block-card");
    const loopCard = cards.find((c) => c.getAttribute("data-block-type") === "Loop")!;
    const ifCard = cards.find((c) => c.getAttribute("data-block-type") === "If")!;
    // Loop exposes a step function; If never does.
    expect(within(loopCard).getByLabelText("Step function")).toBeInTheDocument();
    expect(within(ifCard).queryByLabelText("Step function")).toBeNull();
    // The If block still exposes its own real fields.
    expect(within(ifCard).getByTestId("if-variable")).toBeInTheDocument();
  });

  it("shows a live step count equal to compile() and no warning under the limit", async () => {
    renderEditor({ body: { MetaData: { Name: "T" }, Versions: { 1: spellVersion(5) } } });
    const banner = await screen.findByTestId("step-count");
    expect(banner).toHaveTextContent(`${compile(spellVersion(5)).length} / 255`);
    expect(banner.getAttribute("data-over-limit")).toBe("false");
    expect(screen.queryByTestId("step-count-warning")).toBeNull();
  });

  it("flips a warning when a version compiles past 255 steps", async () => {
    const loop: Record<string, unknown> = {
      Type: "Loop",
      StepFunction: "Priority",
      ...Object.fromEntries(
        Array.from({ length: 30 }, (_, i) => [
          String(i + 1),
          { Type: "Action", type: "spell", spell: i + 1 },
        ]),
      ),
    };
    const version = { Label: "AoE", Actions: [loop] } as unknown as Version;
    renderEditor({ body: { MetaData: { Name: "T" }, Versions: { 1: version } } });
    const banner = await screen.findByTestId("step-count");
    expect(banner.getAttribute("data-over-limit")).toBe("true");
    expect(within(banner).getByTestId("step-count-warning")).toBeInTheDocument();
    expect(banner).toHaveTextContent(`${compile(version).length} / 255`);
  });

  it("surfaces a per-block E_BLOCK_255 finding on an over-long macro block", async () => {
    const version: Version = {
      Label: "Default",
      Actions: [{ Type: "Action", type: "macro", macro: `/cast ${"x".repeat(300)}` }],
    };
    renderEditor({ body: { MetaData: { Name: "T" }, Versions: { 1: version } } });
    const findings = await screen.findByTestId("block-findings");
    const rules = within(findings)
      .getAllByTestId("finding")
      .map((f) => f.getAttribute("data-rule-id"));
    expect(rules).toContain("E_BLOCK_255");
    const blockLimit = within(findings)
      .getAllByTestId("finding")
      .find((f) => f.getAttribute("data-rule-id") === "E_BLOCK_255")!;
    expect(blockLimit.getAttribute("data-severity")).toBe("error");
  });

  it("switches version tabs and preserves the sparse integer-keyed Versions map", async () => {
    const user = userEvent.setup();
    let saved: Sequence | undefined;
    const save = vi.fn(async (body: Sequence) => {
      saved = body;
    });
    renderEditor({
      body: {
        MetaData: { Name: "Sparse", GSEVersion: 3300 },
        Versions: {
          1: { Label: "ST", Actions: [{ Type: "Action", type: "spell", spell: 1 }] },
          3: { Label: "AoE", Actions: [{ Type: "Action", type: "spell", spell: 2 }] },
        },
      },
      save,
    });

    // Two tabs, keyed [1] and [3].
    const tabs = await screen.findAllByTestId("version-tab");
    expect(tabs.map((t) => t.getAttribute("data-version-key"))).toEqual(["1", "3"]);

    // Switch to [3] and rename its label.
    const tab3 = tabs.find((t) => t.getAttribute("data-version-key") === "3")!;
    await user.click(within(tab3).getByRole("tab"));
    const label = screen.getByTestId("version-label");
    await waitFor(() => expect(label).toHaveValue("AoE"));
    await user.clear(label);
    await user.type(label, "Cleave");

    await user.click(screen.getByTestId("editor-save"));
    await waitFor(() => expect(save).toHaveBeenCalled());

    // The saved body keeps both integer keys through an @gse/core round-trip.
    const decoded = decode(encode("sequence", saved!));
    const versions = (decoded.value as Sequence).Versions as Record<string, { Label?: string }>;
    expect(Object.keys(versions).sort()).toEqual(["1", "3"]);
    expect(versions["3"]!.Label).toBe("Cleave");
    expect(versions["1"]!.Label).toBe("ST");
  });

  it("saves the edited body through the injected save (a new revision upstream)", async () => {
    const user = userEvent.setup();
    let saved: Sequence | undefined;
    const save = vi.fn(async (body: Sequence) => {
      saved = body;
    });
    renderEditor({ body: null, save });

    await screen.findByText(/No blocks yet/i);
    await addTopLevelBlock(user, "Action");
    const payload = screen.getByTestId("action-payload");
    await user.clear(payload);
    await user.type(payload, "34026");

    await user.click(screen.getByTestId("editor-save"));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const action = saved!.Versions["1"]!.Actions?.[0] as Record<string, unknown>;
    expect(action.spell).toBe(34026);
    // Saved status is shown.
    expect(await screen.findByTestId("save-status")).toHaveTextContent("Saved");
  });

  it("routes a play context to a version and keeps it an integer through save + round-trip", async () => {
    const user = userEvent.setup();
    let saved: Sequence | undefined;
    const save = vi.fn(async (body: Sequence) => {
      saved = body;
    });
    renderEditor({
      body: {
        MetaData: { Name: "Routed", GSEVersion: 3300 },
        Versions: {
          1: { Label: "Single Target", Actions: [{ Type: "Action", type: "spell", spell: 1 }] },
          2: { Label: "AoE", Actions: [{ Type: "Action", type: "spell", spell: 2 }] },
        },
      },
      save,
    });

    // The matrix only offers the two existing versions — never a missing key.
    const raidSelect = (await screen.findByTestId("route-select-Raid")) as HTMLSelectElement;
    const optionValues = within(raidSelect)
      .getAllByRole("option")
      .map((o) => (o as HTMLOptionElement).value);
    expect(optionValues).toEqual(["", "1", "2"]);

    await user.selectOptions(raidSelect, "2");
    await user.click(screen.getByTestId("editor-save"));
    await waitFor(() => expect(save).toHaveBeenCalled());

    // The route survives an @gse/core round-trip as a CBOR integer, and its
    // target is an integer key that exists in the sparse Versions map.
    const decoded = decode(encode("sequence", saved!)).value as Sequence;
    const meta = decoded.MetaData as Record<string, unknown>;
    expect(meta.Raid).toBe(2);
    expect(typeof meta.Raid).toBe("number");
    expect(Number.isInteger(meta.Raid)).toBe(true);
    expect(Object.keys(decoded.Versions)).toContain("2");
  });

  it("flags a dangling context route with E_VERSION_ROUTE_MISSING from the validator", async () => {
    renderEditor({
      body: {
        MetaData: { Name: "Dangling", GSEVersion: 3300, Raid: 7 },
        Versions: { 1: { Label: "Only", Actions: [{ Type: "Action", type: "spell", spell: 1 }] } },
      },
    });

    const findings = await screen.findByTestId("sequence-findings");
    expect(findings.textContent).toMatch(/E_VERSION_ROUTE_MISSING/);
  });

  it("opens the click simulator tab and grades dormant lines against real spec data", async () => {
    const user = userEvent.setup();
    // SpecID 62 is Arcane Mage (class 8): spell 116 is learned at level 1,
    // spell 1259190 at level 80 — real facts in the shipped 12.1.0 data.
    renderEditor({
      body: {
        MetaData: { Name: "Arcane", GSEVersion: 3300, SpecID: 62 },
        Versions: {
          1: {
            Label: "Default",
            Actions: [
              { Type: "Action", type: "spell", spell: 116 },
              { Type: "Action", type: "spell", spell: 1259190 },
            ],
          },
        },
      },
    });
    await screen.findByTestId("view-simulate");

    // The simulator is off by default; the editing view is shown.
    expect(screen.queryByTestId("click-simulator")).toBeNull();

    await user.click(screen.getByTestId("view-simulate"));
    await screen.findByTestId("click-simulator");

    // At level 20: the level-1 spell is active, the level-80 spell dormant.
    fireEvent.change(screen.getByTestId("sim-level"), { target: { value: "20" } });
    const line116 = screen
      .getAllByTestId("sim-line")
      .find((l) => l.textContent?.includes("/cast 116"))!;
    const lineHigh = screen
      .getAllByTestId("sim-line")
      .find((l) => l.textContent?.includes("/cast 1259190"))!;
    expect(line116.getAttribute("data-dormant")).toBe("false");
    expect(lineHigh.getAttribute("data-dormant")).toBe("true");

    // At level 80 both are learned: nothing dormant.
    fireEvent.change(screen.getByTestId("sim-level"), { target: { value: "80" } });
    expect(
      screen.getAllByTestId("sim-line").every((l) => l.getAttribute("data-dormant") === "false"),
    ).toBe(true);

    // The honest disclosure is present.
    expect(screen.getByTestId("sim-disclosure")).toHaveTextContent(/cooldown/i);
  });
});
