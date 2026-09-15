// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Sequence } from "@gse/core";

import type { WizardOutcome } from "@/lib/wizard/build-bundle";

import { WizardModal, type WizardSaveInput } from "./WizardModal";

afterEach(cleanup);

function noop() {}
async function asyncNoop() {}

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
      /Single Target: 10 compiled steps/,
    );
    expect(screen.getByTestId("wizard-stepcount-2")).toHaveTextContent(/AoE: 15 compiled steps/);
    expect(screen.getByTestId("wizard-blocklengths-1")).toHaveTextContent(/Actions\.1: 40/);
    expect(screen.getByTestId("wizard-blocklengths-2")).toHaveTextContent(/Actions\.1: 55/);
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
});
