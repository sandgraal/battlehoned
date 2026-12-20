// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Finding, Sequence } from "@gse/core";

import type { WizardOutcome } from "@/lib/wizard/build-bundle";
import type { WizardTimeline } from "@/lib/wizard/timeline";
import type { CharacterRecord, WizardDefaults } from "@/lib/store";

import { WizardModal, type WizardSaveInput } from "./WizardModal";

afterEach(cleanup);

function noop() {}
async function asyncNoop() {}

interface ReportOverrides {
  errors?: Finding[];
  warnings?: Finding[];
  stepCount?: Record<string, number>;
  blockLengths?: Record<string, Record<string, number>>;
}

/** A ready outcome whose validation report can be tuned per test. */
function readyReport(overrides: ReportOverrides = {}): WizardOutcome {
  const sequence = {
    MetaData: { Name: "AIO-70", SpecID: 70 },
    Versions: {},
  } as unknown as Sequence;
  return {
    status: "ready",
    gameVersion: "12.1.0",
    bundle: {
      sequence,
      encoded: "!GSE3!SYNTHETIC",
      guide: ["Import this string into GSE."],
      report: {
        errors: overrides.errors ?? [],
        warnings: overrides.warnings ?? [],
        stepCount: overrides.stepCount ?? { "1": 10 },
        blockLengths: overrides.blockLengths ?? { "1": { "Actions.1": 40 } },
        exportLength: 100,
        drops: [],
      },
    },
  } as WizardOutcome;
}

/** A synthetic ready outcome, for exercising the preview's report rendering. */
function readyOutcome(over: Partial<WizardOutcome> = {}): WizardOutcome {
  const sequence = {
    MetaData: { Name: "AIO-70", SpecID: 70 },
    Versions: {},
  } as unknown as Sequence;
  return {
    status: "ready",
    gameVersion: "12.1.0",
    bundle: {
      sequence,
      encoded: "!GSE3!SYNTHETIC",
      guide: ["Import this string into GSE.", "Set your click rate."],
      report: {
        errors: [],
        warnings: [],
        stepCount: { "1": 10, "2": 15 },
        blockLengths: { "1": { "Actions.1": 40 }, "2": { "Actions.1": 55 } },
        exportLength: 100,
        drops: [
          {
            group: "priority",
            index: 0,
            spellId: 12345,
            unlockLevel: 34,
            label: "Wake of Ashes unlocks at level 34",
          },
        ],
      },
    },
    ...over,
  } as WizardOutcome;
}

describe("WizardModal", () => {
  it("renders nothing when closed", () => {
    render(<WizardModal open={false} onClose={noop} onSave={asyncNoop} />);
    expect(screen.queryByTestId("wizard-modal")).not.toBeInTheDocument();
  });

  it("offers no settable-but-inert content control (removed until a consumer exists)", () => {
    render(<WizardModal open onClose={noop} onSave={asyncNoop} />);
    // The only inputs shown are ones the generator actually reads.
    expect(screen.queryByTestId("wizard-content")).not.toBeInTheDocument();
    expect(screen.queryByText(/Content/)).not.toBeInTheDocument();
  });

  it("shows the standing honesty disclosure regardless of the chosen habits", async () => {
    const user = userEvent.setup();
    render(<WizardModal open onClose={noop} onSave={asyncNoop} />);

    const disclosure = screen.getByTestId("wizard-disclosure");
    expect(disclosure).toHaveTextContent(/cannot read/i);

    // Turn cooldowns off — M4-02's guide honesty text vanishes, the modal's does not.
    await user.click(screen.getByTestId("wizard-habit-cooldowns"));
    expect(screen.getByTestId("wizard-disclosure")).toHaveTextContent(/cannot read/i);
  });

  it("collects inputs, generates a bundle for a shipped spec, previews it and saves a revision", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn<(input: WizardSaveInput) => Promise<void>>().mockResolvedValue();
    // Real generator (no seam): Paladin / Retribution / level 70 by default.
    render(<WizardModal open onClose={noop} onSave={onSave} />);

    await user.click(screen.getByTestId("wizard-generate"));

    const preview = await screen.findByTestId("wizard-preview");
    expect(preview).toBeInTheDocument();
    // Step count and per-block lengths are shown from the report.
    expect(screen.getByTestId("wizard-stepcount-1")).toHaveTextContent(/compiled steps/i);
    expect(screen.getByTestId("wizard-blocklengths-1")).toBeInTheDocument();
    // The drops section is present even when nothing unlocks later.
    expect(screen.getByTestId("wizard-drops")).toBeInTheDocument();

    await user.click(screen.getByTestId("wizard-save"));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const arg = onSave.mock.calls[0]![0];
    expect(arg.name.length).toBeGreaterThan(0);
    expect(arg.outcome.status).toBe("ready");
    expect(arg.outcome.bundle.sequence.MetaData.SpecID).toBe(70);
    expect(await screen.findByTestId("wizard-saved")).toBeInTheDocument();
  });

  it("shows the step count, per-block lengths and the 'unlocks at level N' drops", async () => {
    const user = userEvent.setup();
    render(
      <WizardModal open onClose={noop} onSave={asyncNoop} buildBundle={() => readyOutcome()} />,
    );

    await user.click(screen.getByTestId("wizard-generate"));

    expect(await screen.findByTestId("wizard-stepcount-1")).toHaveTextContent(
      /Single Target: 10 of 255 compiled steps/,
    );
    expect(screen.getByTestId("wizard-stepcount-2")).toHaveTextContent(
      /AoE: 15 of 255 compiled steps/,
    );
    expect(screen.getByTestId("wizard-blocklengths-1")).toHaveTextContent(/Actions\.1: 40 of 255/);
    expect(screen.getByTestId("wizard-blocklengths-2")).toHaveTextContent(/Actions\.1: 55 of 255/);
    expect(screen.getByTestId("wizard-drop")).toHaveTextContent(/unlocks at level 34/);
  });

  it("shows an honest no-template path for a spec no one has authored yet", async () => {
    const user = userEvent.setup();
    render(<WizardModal open onClose={noop} onSave={asyncNoop} />);

    // Priest → Discipline (256): no template ships for it (a healer spec).
    await user.selectOptions(screen.getByTestId("wizard-class"), "5");
    await user.click(screen.getByTestId("wizard-generate"));

    expect(await screen.findByTestId("wizard-no-template")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-save")).not.toBeInTheDocument();
    expect(screen.queryByTestId("wizard-preview")).not.toBeInTheDocument();
  });

  it("shows an honest below-floor path for an Initial spec (character below minTemplateLevel)", async () => {
    const user = userEvent.setup();
    render(<WizardModal open onClose={noop} onSave={asyncNoop} />);

    const level = screen.getByTestId("wizard-level");
    await user.clear(level);
    await user.type(level, "5");
    await user.click(screen.getByTestId("wizard-generate"));

    const message = await screen.findByTestId("wizard-below-floor");
    expect(message).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-save")).not.toBeInTheDocument();
  });

  it("makes no claim that the sequence reacts to combat state", async () => {
    const user = userEvent.setup();
    render(
      <WizardModal open onClose={noop} onSave={asyncNoop} buildBundle={() => readyOutcome()} />,
    );
    await user.click(screen.getByTestId("wizard-generate"));
    await screen.findByTestId("wizard-preview");

    const text = screen.getByTestId("wizard-modal").textContent ?? "";
    // No copy may imply GSE reads or reacts to the fight.
    const forbidden = [
      /react(s|ing)? to (your |the )?(buffs?|cooldowns?|resources?|health|enemy|enemies|target count)/i,
      /detect(s|ing)? (your |the )?(buffs?|cooldowns?|resources?|health|enemy|enemies)/i,
      /senses? (your |the )?(buffs?|cooldowns?|resources?|health)/i,
      /knows when .* is (up|ready|available)/i,
      /casts? .* when .* (is )?(off cooldown|available|ready|procs)/i,
    ];
    for (const pattern of forbidden) {
      expect(text).not.toMatch(pattern);
    }
    // And it states the limit plainly.
    expect(text).toMatch(/cannot read/i);
  });

  // --- M4-03: validator gate + step-budget UI ---

  it("disables the save control when the bundle report has an error", async () => {
    const user = userEvent.setup();
    const error: Finding = {
      ruleId: "E_STEPS_255",
      severity: "error",
      versionKey: 1,
      message: "Version 1 compiles to 300 steps; GSE allows 255.",
      fix: "Shorten the priority list.",
    };
    const onSave = vi.fn<(input: WizardSaveInput) => Promise<void>>().mockResolvedValue();
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={onSave}
        buildBundle={() => readyReport({ errors: [error] })}
      />,
    );

    await user.click(screen.getByTestId("wizard-generate"));

    const save = await screen.findByTestId("wizard-save");
    expect(save).toBeDisabled();
    // The reason is honest, not silent.
    expect(screen.getByTestId("wizard-gate-blocked")).toHaveTextContent(/disabled/i);
    expect(screen.getByTestId("wizard-gate-blocked")).toHaveTextContent(/validation error/i);

    // Clicking the disabled control never reaches onSave.
    await user.click(save);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("enables the save control when the bundle report is clean", async () => {
    const user = userEvent.setup();
    render(
      <WizardModal open onClose={noop} onSave={asyncNoop} buildBundle={() => readyReport()} />,
    );

    await user.click(screen.getByTestId("wizard-generate"));

    const save = await screen.findByTestId("wizard-save");
    expect(save).toBeEnabled();
    expect(screen.queryByTestId("wizard-gate-blocked")).not.toBeInTheDocument();
  });

  it("shows the compiled step count and per-block lengths against the 255 limits", async () => {
    const user = userEvent.setup();
    render(
      <WizardModal open onClose={noop} onSave={asyncNoop} buildBundle={() => readyReport()} />,
    );

    await user.click(screen.getByTestId("wizard-generate"));

    expect(await screen.findByTestId("wizard-stepcount-1")).toHaveTextContent(
      /Single Target: 10 of 255 compiled steps/,
    );
    expect(screen.getByTestId("wizard-blocklengths-1")).toHaveTextContent(/Actions\.1: 40 of 255/);
    // The step budget carries the Lua-error framing, and never calls it a "stall".
    const budget = screen.getByTestId("wizard-stepcounts");
    expect(budget).toHaveTextContent(/Lua/);
    expect(budget).toHaveTextContent(/255/);
    expect(budget.textContent ?? "").not.toMatch(/stall/i);
  });

  it("flags a route over the 255 limit with the Lua-error framing (not a stall)", async () => {
    const user = userEvent.setup();
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={asyncNoop}
        buildBundle={() =>
          readyReport({
            stepCount: { "1": 300 },
            blockLengths: { "1": { "Actions.1": 260 } },
          })
        }
      />,
    );

    await user.click(screen.getByTestId("wizard-generate"));

    const over = await screen.findByTestId("wizard-budget-over-1");
    expect(over).toHaveTextContent(/fails in game/i);
    expect(over).toHaveTextContent(/Lua error/i);
    expect(screen.getByTestId("wizard-route-1")).toHaveAttribute("data-over-budget", "true");
  });

  it("renders each E_/W_ finding with its rule id and severity, not just a count", async () => {
    const user = userEvent.setup();
    const errors: Finding[] = [
      {
        ruleId: "E_BLOCK_255",
        severity: "error",
        versionKey: 1,
        message: "A compiled block exceeds 255 characters.",
        fix: "Split the block.",
      },
    ];
    const warnings: Finding[] = [
      {
        ruleId: "W_OVER_DISCORD",
        severity: "warning",
        message: "The export is over Discord's 2000-character limit.",
      },
    ];
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={asyncNoop}
        buildBundle={() => readyReport({ errors, warnings })}
      />,
    );

    await user.click(screen.getByTestId("wizard-generate"));

    const rows = await screen.findAllByTestId("wizard-finding");
    expect(rows).toHaveLength(2);

    const errorRow = rows.find((r) => r.getAttribute("data-rule-id") === "E_BLOCK_255");
    expect(errorRow).toBeDefined();
    expect(errorRow).toHaveAttribute("data-severity", "error");
    expect(errorRow).toHaveTextContent("E_BLOCK_255");
    expect(errorRow).toHaveTextContent(/exceeds 255 characters/);
    expect(errorRow).toHaveTextContent(/Split the block/);

    const warnRow = rows.find((r) => r.getAttribute("data-rule-id") === "W_OVER_DISCORD");
    expect(warnRow).toBeDefined();
    expect(warnRow).toHaveAttribute("data-severity", "warning");
    expect(warnRow).toHaveTextContent("W_OVER_DISCORD");
  });

  it("lets a warning-only bundle save — warnings inform but do not block", async () => {
    const user = userEvent.setup();
    const warnings: Finding[] = [
      {
        ruleId: "W_CHECKSUM_PRESENT",
        severity: "warning",
        message: "The model carries a Checksum GSE will reject as tampered.",
      },
    ];
    const onSave = vi.fn<(input: WizardSaveInput) => Promise<void>>().mockResolvedValue();
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={onSave}
        buildBundle={() => readyReport({ warnings })}
      />,
    );

    await user.click(screen.getByTestId("wizard-generate"));

    const save = await screen.findByTestId("wizard-save");
    expect(save).toBeEnabled();
    expect(screen.queryByTestId("wizard-gate-blocked")).not.toBeInTheDocument();
    // The warning is still surfaced with its rule id.
    expect(screen.getByTestId("wizard-finding")).toHaveTextContent("W_CHECKSUM_PRESENT");

    await user.click(save);
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  });

  // --- M7-02: optional "import from character" step ---

  /** A replay-backed import seam: resolves a prefill, never a live call. */
  function importResolving(prefill: {
    level: number;
    classId: number;
    specId: number;
    className: string;
    specName: string;
  }) {
    return vi.fn(async () => prefill);
  }

  async function fillAndImport(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByTestId("wizard-import-realm"), "Area 52");
    await user.type(screen.getByTestId("wizard-import-name"), "Adventurer");
    await user.click(screen.getByTestId("wizard-import-submit"));
  }

  it("pre-fills class, spec and level from an imported character", async () => {
    const user = userEvent.setup();
    // Retribution Paladin (class 2, spec 70), level 68 — a templated spec.
    const importCharacter = importResolving({
      level: 68,
      classId: 2,
      specId: 70,
      className: "Paladin",
      specName: "Retribution",
    });
    render(
      <WizardModal open onClose={noop} onSave={asyncNoop} importCharacter={importCharacter} />,
    );

    await fillAndImport(user);

    await waitFor(() => expect(importCharacter).toHaveBeenCalledTimes(1));
    // The class/spec/level fields are populated from the import.
    expect(screen.getByTestId("wizard-class")).toHaveValue("2");
    expect(screen.getByTestId("wizard-spec")).toHaveValue("70");
    expect(screen.getByTestId("wizard-level")).toHaveValue(68);
    // And the honest "imported …" line names what was read.
    expect(screen.getByTestId("wizard-import-result")).toHaveTextContent(/Retribution Paladin/);
    expect(screen.getByTestId("wizard-import-result")).toHaveTextContent(/level 68/);
  });

  it("imports only class/spec/level and leaves the habits for the player to choose", async () => {
    const user = userEvent.setup();
    const importCharacter = importResolving({
      level: 70,
      classId: 2,
      specId: 70,
      className: "Paladin",
      specName: "Retribution",
    });
    render(
      <WizardModal open onClose={noop} onSave={asyncNoop} importCharacter={importCharacter} />,
    );

    const aoeBefore = (screen.getByTestId("wizard-habit-aoe") as HTMLInputElement).checked;
    const petBefore = (screen.getByTestId("wizard-habit-pet") as HTMLInputElement).checked;

    await fillAndImport(user);
    await waitFor(() => expect(importCharacter).toHaveBeenCalled());

    // Habits are untouched by the import — the player still owns them.
    expect((screen.getByTestId("wizard-habit-aoe") as HTMLInputElement).checked).toBe(aoeBefore);
    expect((screen.getByTestId("wizard-habit-pet") as HTMLInputElement).checked).toBe(petBefore);
  });

  it("lets the player still edit the imported fields", async () => {
    const user = userEvent.setup();
    const importCharacter = importResolving({
      level: 68,
      classId: 2,
      specId: 70,
      className: "Paladin",
      specName: "Retribution",
    });
    render(
      <WizardModal open onClose={noop} onSave={asyncNoop} importCharacter={importCharacter} />,
    );

    await fillAndImport(user);
    await waitFor(() => expect(screen.getByTestId("wizard-level")).toHaveValue(68));

    const level = screen.getByTestId("wizard-level");
    await user.clear(level);
    await user.type(level, "80");
    expect(level).toHaveValue(80);
    // Editing invalidates the "imported …" note so it can never mislead.
    expect(screen.queryByTestId("wizard-import-result")).not.toBeInTheDocument();
  });

  it("falls through to the honest no-template path when the imported spec has none", async () => {
    const user = userEvent.setup();
    // Holy Paladin (class 2, spec 65) — a healer, so no rotation template ships
    // for it; the wizard shows the honest scope note instead (M10-01).
    const importCharacter = importResolving({
      level: 90,
      classId: 2,
      specId: 65,
      className: "Paladin",
      specName: "Holy",
    });
    render(
      <WizardModal open onClose={noop} onSave={asyncNoop} importCharacter={importCharacter} />,
    );

    await fillAndImport(user);
    await waitFor(() => expect(screen.getByTestId("wizard-spec")).toHaveValue("65"));

    // The import filled the fields; generating shows the honest no-template path.
    await user.click(screen.getByTestId("wizard-generate"));
    expect(await screen.findByTestId("wizard-no-template")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-preview")).not.toBeInTheDocument();
  });

  it("shows an honest error and keeps the manual wizard working when the import fails", async () => {
    const user = userEvent.setup();
    const importCharacter = vi.fn(async () => {
      throw new Error("We couldn’t find that character. Fill the wizard in below instead.");
    });
    render(
      <WizardModal open onClose={noop} onSave={asyncNoop} importCharacter={importCharacter} />,
    );

    await fillAndImport(user);

    const error = await screen.findByTestId("wizard-import-error");
    expect(error).toHaveTextContent(/couldn.t find that character/i);

    // The manual wizard still works: default Ret Paladin 70 generates a preview.
    await user.click(screen.getByTestId("wizard-generate"));
    expect(await screen.findByTestId("wizard-preview")).toBeInTheDocument();
  });

  it("makes no live call on mount — the import only runs when the player asks", () => {
    const importCharacter = vi.fn(async () => ({
      level: 70,
      classId: 2,
      specId: 70,
      className: "Paladin",
      specName: "Retribution",
    }));
    render(
      <WizardModal open onClose={noop} onSave={asyncNoop} importCharacter={importCharacter} />,
    );
    expect(importCharacter).not.toHaveBeenCalled();
  });

  // --- M7-04: deeper pre-fill — talent loadout drives the known-spell set ---

  /** An import seam resolving a Ret Paladin with a one-talent active loadout. */
  function importWithLoadout(talentSpellIds: readonly number[]) {
    return vi.fn(async () => ({
      level: 70,
      classId: 2,
      specId: 70,
      className: "Paladin",
      specName: "Retribution",
      talentSpellIds,
    }));
  }

  /** A timeline seam that reflects the passed loadout: marks talent 255937 taken. */
  function loadoutAwareTimeline(): (
    specId: number,
    options?: { characterTalents?: ReadonlySet<number> },
  ) => WizardTimeline {
    return (_specId, options) => ({
      status: "ok",
      specId: 70,
      gameVersion: "12.1.0",
      floor: 10,
      rows: [
        { spellId: 1001, name: "Early Strike", unlockLevel: 5, talent: false, granted: false },
        {
          spellId: 255937,
          name: "Chosen Talent",
          unlockLevel: null,
          talent: true,
          granted: false,
          ...(options?.characterTalents ? { taken: options.characterTalents.has(255937) } : {}),
        },
      ],
    });
  }

  it("pre-fills the talent loadout and the timeline reflects this character", async () => {
    const user = userEvent.setup();
    const importCharacter = importWithLoadout([255937]);
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={asyncNoop}
        importCharacter={importCharacter}
        timeline={loadoutAwareTimeline()}
      />,
    );

    await fillAndImport(user);
    await waitFor(() => expect(importCharacter).toHaveBeenCalled());

    // The honest note names the loadout it read.
    expect(screen.getByTestId("wizard-import-result")).toHaveTextContent(/1 talent/);

    // The talent row now reflects this character: taken, not the baseline label.
    const talent = screen
      .getAllByTestId("wizard-timeline-entry")
      .find((el) => el.dataset.spellId === "255937")!;
    expect(talent).toHaveAttribute("data-taken", "true");
    expect(talent).toHaveTextContent(/on your talent loadout/i);
  });

  it("falls back to the spec baseline when no loadout is available", async () => {
    const user = userEvent.setup();
    const importCharacter = importWithLoadout([]);
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={asyncNoop}
        importCharacter={importCharacter}
        timeline={loadoutAwareTimeline()}
      />,
    );

    await fillAndImport(user);
    await waitFor(() => expect(importCharacter).toHaveBeenCalled());

    // The note says it fell back honestly.
    expect(screen.getByTestId("wizard-import-result")).toHaveTextContent(/spec baseline/i);
    // With an empty loadout the character is still known — the talent row is
    // marked "not on your loadout", not left in the anonymous baseline state.
    const talent = screen
      .getAllByTestId("wizard-timeline-entry")
      .find((el) => el.dataset.spellId === "255937")!;
    expect(talent).toHaveAttribute("data-taken", "false");
  });

  it("passes the loadout's talent ids to the generator on generate", async () => {
    const user = userEvent.setup();
    const importCharacter = importWithLoadout([255937, 375576]);
    const buildBundle = vi.fn(() => readyReport());
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={asyncNoop}
        importCharacter={importCharacter}
        buildBundle={buildBundle}
      />,
    );

    await fillAndImport(user);
    await waitFor(() => expect(importCharacter).toHaveBeenCalled());
    await user.click(screen.getByTestId("wizard-generate"));

    expect(buildBundle).toHaveBeenCalledWith(
      expect.objectContaining({ specId: 70, talentSpellIds: [255937, 375576] }),
    );
  });

  it("drops the loadout from the generator after the player switches spec", async () => {
    const user = userEvent.setup();
    const importCharacter = importWithLoadout([255937]);
    const buildBundle = vi.fn(() => readyReport());
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={asyncNoop}
        importCharacter={importCharacter}
        buildBundle={buildBundle}
      />,
    );

    await fillAndImport(user);
    await waitFor(() => expect(screen.getByTestId("wizard-spec")).toHaveValue("70"));
    // Switch to another Paladin spec — the imported loadout no longer applies.
    fireEvent.change(screen.getByTestId("wizard-spec"), { target: { value: "66" } });
    await user.click(screen.getByTestId("wizard-generate"));

    expect(buildBundle).toHaveBeenCalledWith(
      expect.objectContaining({ specId: 66, talentSpellIds: undefined }),
    );
  });

  it("the loadout pre-fill copy makes no combat-state claim", async () => {
    const user = userEvent.setup();
    const importCharacter = importWithLoadout([255937]);
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={asyncNoop}
        importCharacter={importCharacter}
        timeline={loadoutAwareTimeline()}
      />,
    );
    await fillAndImport(user);
    await waitFor(() => expect(importCharacter).toHaveBeenCalled());

    const text =
      (screen.getByTestId("wizard-import").textContent ?? "") +
      (screen.getByTestId("wizard-timeline").textContent ?? "");
    const forbidden = [
      /react(s|ing)? to (your |the )?(buffs?|cooldowns?|resources?|health|enemy|enemies|target count)/i,
      /knows when .* is (up|ready|available)/i,
      /casts? .* when .* (is )?(off cooldown|available|ready|procs)/i,
    ];
    for (const pattern of forbidden) expect(text).not.toMatch(pattern);
  });

  // --- M4-05: "grows with you" level slider ---

  /** A deterministic timeline seam: one early level line, one late one, one talent. */
  function timelineSeam(): (specId: number) => WizardTimeline {
    return () => ({
      status: "ok",
      specId: 70,
      gameVersion: "12.1.0",
      floor: 10,
      rows: [
        { spellId: 1001, name: "Early Strike", unlockLevel: 5, talent: false, granted: false },
        { spellId: 1002, name: "Late Blade", unlockLevel: 40, talent: false, granted: false },
        { spellId: 1003, name: "Chosen Talent", unlockLevel: null, talent: true, granted: false },
      ],
    });
  }

  it("renders a level slider synced with the number input", async () => {
    const user = userEvent.setup();
    render(<WizardModal open onClose={noop} onSave={asyncNoop} timeline={timelineSeam()} />);

    const slider = screen.getByTestId("wizard-level-slider");
    expect(slider).toHaveAttribute("type", "range");

    // Scrubbing the slider updates the number input (both drive `level`).
    fireEvent.change(slider, { target: { value: "42" } });
    await waitFor(() => expect(screen.getByTestId("wizard-level")).toHaveValue(42));

    // Typing in the number input updates the slider.
    const number = screen.getByTestId("wizard-level");
    await user.clear(number);
    await user.type(number, "8");
    expect(screen.getByTestId("wizard-level-slider")).toHaveValue("8");
  });

  it("splits the timeline into active-now and dormant lines, live as the slider moves", async () => {
    render(<WizardModal open onClose={noop} onSave={asyncNoop} timeline={timelineSeam()} />);

    const slider = screen.getByTestId("wizard-level-slider");

    // At level 10: Early Strike (5) is active, Late Blade (40) is dormant.
    fireEvent.change(slider, { target: { value: "10" } });
    const early = () =>
      screen.getAllByTestId("wizard-timeline-entry").find((el) => el.dataset.spellId === "1001")!;
    const late = () =>
      screen.getAllByTestId("wizard-timeline-entry").find((el) => el.dataset.spellId === "1002")!;
    expect(early()).toHaveAttribute("data-active", "true");
    expect(late()).toHaveAttribute("data-active", "false");
    expect(late()).toHaveTextContent(/unlocks at level 40/);

    // Slide up to 50: Late Blade wakes up.
    fireEvent.change(slider, { target: { value: "50" } });
    expect(late()).toHaveAttribute("data-active", "true");

    // The talent line is neither active nor dormant — it is talent-gated.
    const talent = screen
      .getAllByTestId("wizard-timeline-entry")
      .find((el) => el.dataset.spellId === "1003")!;
    expect(talent).toHaveAttribute("data-active", "talent");
    expect(talent).toHaveTextContent(/talent/i);
  });

  it("names the game version the timeline data is for", () => {
    render(<WizardModal open onClose={noop} onSave={asyncNoop} timeline={timelineSeam()} />);
    expect(screen.getByTestId("wizard-timeline")).toHaveTextContent(/12\.1\.0/);
  });

  it("hides the timeline for a spec with no template (the no-template path carries the copy)", () => {
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={asyncNoop}
        timeline={() => ({ status: "none", specId: 256 })}
      />,
    );
    expect(screen.queryByTestId("wizard-timeline")).not.toBeInTheDocument();
  });

  it("the slider and its timeline make no combat-state claim", () => {
    render(<WizardModal open onClose={noop} onSave={asyncNoop} timeline={timelineSeam()} />);
    const text = screen.getByTestId("wizard-timeline").textContent ?? "";
    const forbidden = [
      /react(s|ing)? to (your |the )?(buffs?|cooldowns?|resources?|health|enemy|enemies|target count)/i,
      /knows when .* is (up|ready|available)/i,
      /casts? .* when .* (is )?(off cooldown|available|ready|procs)/i,
    ];
    for (const pattern of forbidden) expect(text).not.toMatch(pattern);
  });

  it("scrubbing the slider invalidates a stale preview", async () => {
    const user = userEvent.setup();
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={asyncNoop}
        buildBundle={() => readyReport()}
        timeline={timelineSeam()}
      />,
    );

    await user.click(screen.getByTestId("wizard-generate"));
    expect(await screen.findByTestId("wizard-preview")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("wizard-level-slider"), { target: { value: "33" } });
    expect(screen.queryByTestId("wizard-preview")).not.toBeInTheDocument();
  });
});

// --- M9-05: preferences and character roster ---

describe("WizardModal preferences and roster (M9-05)", () => {
  const FURY: WizardDefaults = {
    classId: 1,
    specId: 72,
    level: 80,
    habits: { cooldowns: false, aoe: true, pet: false, autoTarget: false },
  };

  function rosterCharacter(over: Partial<CharacterRecord> = {}): CharacterRecord {
    return {
      id: "char-1",
      region: "us",
      realm: "Area 52",
      name: "Bootybay",
      classId: 2,
      specId: 70,
      level: 68,
      className: "Paladin",
      specName: "Retribution",
      talentSpellIds: [12345],
      savedAt: "2026-09-20T00:00:00.000Z",
      ...over,
    };
  }

  it("restores the last spec/level/habits when reopened", () => {
    render(<WizardModal open onClose={noop} onSave={asyncNoop} wizardDefaults={FURY} />);

    expect(screen.getByTestId("wizard-class")).toHaveValue("1");
    expect(screen.getByTestId("wizard-spec")).toHaveValue("72");
    expect(screen.getByTestId("wizard-level")).toHaveValue(80);
    expect((screen.getByTestId("wizard-habit-aoe") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId("wizard-habit-cooldowns") as HTMLInputElement).checked).toBe(false);
  });

  it("keeps the built-in Paladin/Ret/70 defaults when nothing is stored", () => {
    render(<WizardModal open onClose={noop} onSave={asyncNoop} wizardDefaults={null} />);

    expect(screen.getByTestId("wizard-class")).toHaveValue("2");
    expect(screen.getByTestId("wizard-spec")).toHaveValue("70");
    expect(screen.getByTestId("wizard-level")).toHaveValue(70);
  });

  it("waits for the store to load, then restores once the preference arrives", () => {
    const { rerender } = render(
      <WizardModal open onClose={noop} onSave={asyncNoop} wizardDefaults={undefined} />,
    );
    // Still loading: the built-in defaults stand.
    expect(screen.getByTestId("wizard-level")).toHaveValue(70);

    rerender(<WizardModal open onClose={noop} onSave={asyncNoop} wizardDefaults={FURY} />);
    expect(screen.getByTestId("wizard-level")).toHaveValue(80);
    expect(screen.getByTestId("wizard-spec")).toHaveValue("72");
  });

  it("persists spec/level/habits changes so the next open resumes them", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={asyncNoop}
        wizardDefaults={null}
        onWizardDefaultsChange={onChange}
      />,
    );

    await user.click(screen.getByTestId("wizard-habit-pet"));

    const last = onChange.mock.calls.at(-1)?.[0] as WizardDefaults | undefined;
    expect(last?.habits.pet).toBe(true);
  });

  it("does not overwrite a stored preference before the restore has been applied", () => {
    const onChange = vi.fn();
    // `undefined` means the store is still loading; the modal must not write its
    // built-in defaults over what is on disk before the real value arrives.
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={asyncNoop}
        wizardDefaults={undefined}
        onWizardDefaultsChange={onChange}
      />,
    );

    expect(onChange).not.toHaveBeenCalled();
  });

  it("offers saved characters and pre-fills the form from one", async () => {
    const user = userEvent.setup();
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={asyncNoop}
        wizardDefaults={null}
        savedCharacters={[rosterCharacter()]}
      />,
    );

    const entry = screen.getByTestId("wizard-roster-entry");
    expect(entry).toHaveTextContent(/Bootybay/);
    expect(entry).toHaveTextContent(/Retribution Paladin/);

    await user.click(screen.getByTestId("wizard-roster-use"));

    expect(screen.getByTestId("wizard-class")).toHaveValue("2");
    expect(screen.getByTestId("wizard-spec")).toHaveValue("70");
    expect(screen.getByTestId("wizard-level")).toHaveValue(68);
    expect(screen.getByTestId("wizard-import-result")).toHaveTextContent(/Retribution Paladin/);
  });

  it("makes no combat-state claim in the roster copy", () => {
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={asyncNoop}
        wizardDefaults={null}
        savedCharacters={[rosterCharacter()]}
      />,
    );
    const text = screen.getByTestId("wizard-roster").textContent ?? "";
    expect(text).not.toMatch(/buff|cooldown|resource|health|enemy|proc/i);
  });

  it("saves an imported character to the roster", async () => {
    const user = userEvent.setup();
    const onSaveCharacter = vi.fn();
    const importCharacter = vi.fn(async () => ({
      level: 68,
      classId: 2,
      specId: 70,
      className: "Paladin",
      specName: "Retribution",
      talentSpellIds: [999],
    }));
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={asyncNoop}
        wizardDefaults={null}
        importCharacter={importCharacter}
        onSaveCharacter={onSaveCharacter}
      />,
    );

    await user.type(screen.getByTestId("wizard-import-realm"), "Area 52");
    await user.type(screen.getByTestId("wizard-import-name"), "Bootybay");
    await user.click(screen.getByTestId("wizard-import-submit"));
    await waitFor(() => expect(importCharacter).toHaveBeenCalled());

    await user.click(screen.getByTestId("wizard-roster-save"));

    expect(onSaveCharacter).toHaveBeenCalledTimes(1);
    const saved = onSaveCharacter.mock.calls[0]?.[0];
    expect(saved).toMatchObject({
      region: "us",
      realm: "Area 52",
      name: "Bootybay",
      classId: 2,
      specId: 70,
      level: 68,
      talentSpellIds: [999],
    });
  });

  it("removes a saved character from the roster", async () => {
    const user = userEvent.setup();
    const onRemoveCharacter = vi.fn();
    render(
      <WizardModal
        open
        onClose={noop}
        onSave={asyncNoop}
        wizardDefaults={null}
        savedCharacters={[rosterCharacter({ id: "to-remove" })]}
        onRemoveCharacter={onRemoveCharacter}
      />,
    );

    await user.click(screen.getByTestId("wizard-roster-remove"));
    expect(onRemoveCharacter).toHaveBeenCalledWith("to-remove");
  });
});
