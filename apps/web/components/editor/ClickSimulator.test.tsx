// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Sequence, Version } from "@gse/core";

import { ClickSimulator } from "./ClickSimulator";

afterEach(cleanup);

const castVersion = (...ids: number[]): Version => ({
  Label: "Default",
  Actions: ids.map((id) => ({ Type: "Action" as const, type: "spell" as const, spell: id })),
});

function seqWith(version: Version): Sequence {
  return { MetaData: {}, Versions: { 1: version } };
}

/** Every rendered click row, in order. */
function clickRows() {
  return screen.getAllByTestId("sim-click");
}

describe("ClickSimulator", () => {
  it("renders the attempted line per click for a version at the chosen level and rate", () => {
    render(
      <ClickSimulator body={seqWith(castVersion(100, 200))} versionKey={1} gameVersion="12.1.0" />,
    );
    const rows = clickRows();
    // Two sequential /cast lines → two clicks, one attempted line each.
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByTestId("sim-line")).toHaveTextContent("/cast 100");
    expect(within(rows[1]!).getByTestId("sim-line")).toHaveTextContent("/cast 200");
    // The step-count summary is shown.
    expect(screen.getByTestId("sim-step-count")).toHaveTextContent("2");
  });

  it("highlights a line dormant when its spell is unknown at the level, active at or after unlock", () => {
    // 100 is known at any level here; 900 is learned at level 30.
    const knownSpellsAt = (level: number) => new Set<number>(level >= 30 ? [100, 900] : [100]);
    render(
      <ClickSimulator
        body={seqWith(castVersion(100, 900))}
        versionKey={1}
        gameVersion="12.1.0"
        knownSpellsAt={knownSpellsAt}
      />,
    );

    // Default level 80: both known, nothing dormant.
    const linesAt80 = screen.getAllByTestId("sim-line");
    expect(linesAt80.every((l) => l.getAttribute("data-dormant") === "false")).toBe(true);

    // Drop to level 20: the level-30 spell is now dormant, the level-1 one is not.
    fireEvent.change(screen.getByTestId("sim-level"), { target: { value: "20" } });

    const line100 = screen
      .getAllByTestId("sim-line")
      .find((l) => l.textContent?.includes("/cast 100"))!;
    const line900 = screen
      .getAllByTestId("sim-line")
      .find((l) => l.textContent?.includes("/cast 900"))!;
    expect(line100.getAttribute("data-dormant")).toBe("false");
    expect(line900.getAttribute("data-dormant")).toBe("true");
    expect(within(line900).getByTestId("sim-dormant-badge")).toHaveTextContent(/dormant/i);
  });

  it("grades nothing dormant and says spell knowledge is unchecked without a resolver", () => {
    render(
      <ClickSimulator body={seqWith(castVersion(100, 900))} versionKey={1} gameVersion="12.1.0" />,
    );
    expect(screen.getByTestId("sim-no-spec")).toBeInTheDocument();
    const lines = screen.getAllByTestId("sim-line");
    expect(lines.every((l) => l.getAttribute("data-dormant") === "false")).toBe(true);
    // The disclosure still says spell knowledge was not checked.
    const disclosure = screen.getByTestId("sim-disclosure");
    expect(disclosure).toHaveTextContent(/not checked/i);
  });

  it("shows the model-limits disclosure honestly, with no combat-state claim", () => {
    render(<ClickSimulator body={seqWith(castVersion(100))} versionKey={1} gameVersion="12.1.0" />);
    const items = screen.getAllByTestId("sim-not-modelled");
    expect(items.length).toBeGreaterThan(0);
    const text = screen.getByTestId("sim-disclosure").textContent!.toLowerCase();
    for (const topic of ["cooldown", "buff", "health", "resource", "enemy count"]) {
      expect(text).toContain(topic);
    }
    // No copy anywhere in the view may claim the sequence reacts to combat.
    const all = screen.getByTestId("click-simulator").textContent!.toLowerCase();
    for (const claim of [
      "reacts to",
      "responds to",
      "detects cooldown",
      "detects buff",
      "when the buff",
      "if the cooldown",
      "based on your health",
    ]) {
      expect(all).not.toContain(claim);
    }
  });

  it("adds blank clicks when the click rate is faster (a Pause expands)", async () => {
    const user = userEvent.setup();
    const pauseVersion: Version = { Label: "Default", Actions: [{ Type: "Pause", MS: 1000 }] };
    render(<ClickSimulator body={seqWith(pauseVersion)} versionKey={1} gameVersion="12.1.0" />);

    // Default 250 ms → ceil(1000/250) = 4 blank clicks.
    expect(clickRows()).toHaveLength(4);
    expect(screen.getAllByTestId("sim-blank-click")).toHaveLength(4);

    await user.selectOptions(screen.getByTestId("sim-click-rate"), "100");
    // 100 ms → ceil(1000/100) = 10 blank clicks.
    expect(clickRows()).toHaveLength(10);
  });

  it("shows an empty state for a version with no blocks", () => {
    render(
      <ClickSimulator
        body={seqWith({ Label: "Default", Actions: [] })}
        versionKey={1}
        gameVersion="12.1.0"
      />,
    );
    expect(screen.getByTestId("sim-empty")).toBeInTheDocument();
  });

  // --- M9-05: the click rate is a remembered preference ---

  it("starts from a stored click rate when one is provided", () => {
    render(
      <ClickSimulator
        body={seqWith(castVersion(100))}
        versionKey={1}
        gameVersion="12.1.0"
        clickRateMs={100}
      />,
    );
    expect(screen.getByTestId("sim-click-rate")).toHaveValue("100");
  });

  it("persists the chosen click rate", async () => {
    const user = userEvent.setup();
    const onClickRateChange = vi.fn();
    render(
      <ClickSimulator
        body={seqWith(castVersion(100))}
        versionKey={1}
        gameVersion="12.1.0"
        onClickRateChange={onClickRateChange}
      />,
    );

    await user.selectOptions(screen.getByTestId("sim-click-rate"), "100");
    expect(onClickRateChange).toHaveBeenLastCalledWith(100);
  });

  it("seeds the click rate once the stored preference loads after mount", () => {
    const { rerender } = render(
      <ClickSimulator body={seqWith(castVersion(100))} versionKey={1} gameVersion="12.1.0" />,
    );
    // Default GSE rate before the preference arrives.
    expect(screen.getByTestId("sim-click-rate")).toHaveValue("250");

    rerender(
      <ClickSimulator
        body={seqWith(castVersion(100))}
        versionKey={1}
        gameVersion="12.1.0"
        clickRateMs={100}
      />,
    );
    expect(screen.getByTestId("sim-click-rate")).toHaveValue("100");
  });
});
