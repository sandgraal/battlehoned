import { describe, expect, it } from "vitest";

import { buildWizardBundle, type WizardInputs } from "./build-bundle";

const HABITS = { cooldowns: true, aoe: false, pet: false, autoTarget: false };

function inputs(over: Partial<WizardInputs> = {}): WizardInputs {
  return {
    specId: 70, // Retribution — a shipped template
    level: 70,
    habits: HABITS,
    ...over,
  };
}

describe("buildWizardBundle", () => {
  it("builds a validated bundle for a shipped spec (Retribution 70)", () => {
    const outcome = buildWizardBundle(inputs());
    expect(outcome.status).toBe("ready");
    if (outcome.status !== "ready") return;

    // The bundle is a decoded Sequence model with compiled step counts.
    expect(outcome.bundle.sequence.MetaData.SpecID).toBe(70);
    const routeKeys = Object.keys(outcome.bundle.report.stepCount);
    expect(routeKeys.length).toBeGreaterThan(0);
    for (const key of routeKeys) {
      expect(outcome.bundle.report.stepCount[key]).toBeGreaterThan(0);
      expect(outcome.bundle.report.blockLengths[key]).toBeDefined();
    }
    expect(outcome.gameVersion).toBe("12.1.0");
  });

  it("reports no template for a spec no one has authored yet (Discipline 256)", () => {
    const outcome = buildWizardBundle(inputs({ specId: 256 }));
    expect(outcome).toEqual({ status: "no-template", specId: 256 });
  });

  it("reports below-floor for a character below the template's minTemplateLevel", () => {
    const outcome = buildWizardBundle(inputs({ level: 5 }));
    expect(outcome.status).toBe("below-floor");
    if (outcome.status !== "below-floor") return;
    expect(outcome.level).toBe(5);
    expect(outcome.floor).toBeGreaterThan(5);
  });

  it("passes each habit through to the generator (cooldowns off drops the gated line)", () => {
    const withCds = buildWizardBundle(inputs({ habits: { ...HABITS, cooldowns: true } }));
    const withoutCds = buildWizardBundle(inputs({ habits: { ...HABITS, cooldowns: false } }));
    expect(withCds.status).toBe("ready");
    expect(withoutCds.status).toBe("ready");
    if (withCds.status !== "ready" || withoutCds.status !== "ready") return;
    // Turning cooldowns off removes the gated cooldown steps, so the compiled
    // single-target step count is not larger than with them on.
    const on = withCds.bundle.report.stepCount["1"] ?? 0;
    const off = withoutCds.bundle.report.stepCount["1"] ?? 0;
    expect(off).toBeLessThanOrEqual(on);
  });
});
