// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ROUTING_CONTEXTS } from "@/lib/editor/sequence-model";

import { VersionRouting } from "./VersionRouting";

afterEach(cleanup);

/** A minimal wiring: two versions, no context routed yet. */
function renderMatrix(overrides?: {
  versionKeys?: number[];
  routeFor?: (context: string) => number | undefined;
}) {
  const onRoute = vi.fn();
  render(
    <VersionRouting
      versionKeys={overrides?.versionKeys ?? [1, 2]}
      routeFor={(context) => overrides?.routeFor?.(context)}
      versionLabel={(key) => (key === 2 ? "AoE" : "Single Target")}
      onRoute={onRoute}
    />,
  );
  return { onRoute };
}

describe("VersionRouting matrix", () => {
  it("shows a row for every MetaData context and the Default fallback", () => {
    renderMatrix();
    for (const context of ROUTING_CONTEXTS) {
      expect(screen.getByTestId(`route-row-${context}`)).toBeTruthy();
    }
    expect(screen.getByTestId("route-row-Raid")).toBeTruthy();
    expect(screen.getByTestId("route-row-MythicPlus")).toBeTruthy();
    expect(screen.getByTestId("route-row-Default")).toBeTruthy();
  });

  it("routes a context to an existing version, passing an integer version key", async () => {
    const user = userEvent.setup();
    const { onRoute } = renderMatrix();
    const select = screen.getByTestId("route-select-Raid") as HTMLSelectElement;
    await user.selectOptions(select, "2");
    expect(onRoute).toHaveBeenCalledWith("Raid", 2);
    const [, versionKey] = onRoute.mock.lastCall ?? [];
    expect(Number.isInteger(versionKey)).toBe(true);
  });

  it("clears a route back to Default when 'Use Default' is chosen", async () => {
    const user = userEvent.setup();
    const { onRoute } = renderMatrix({ routeFor: (c) => (c === "PVP" ? 2 : undefined) });
    const select = screen.getByTestId("route-select-PVP") as HTMLSelectElement;
    await user.selectOptions(select, "");
    expect(onRoute).toHaveBeenCalledWith("PVP", undefined);
  });

  it("only offers versions that exist — no option for a missing version (prevents a dangling route)", () => {
    renderMatrix({ versionKeys: [1, 2] });
    const select = screen.getByTestId("route-select-Raid");
    const optionValues = within(select)
      .getAllByRole("option")
      .map((o) => (o as HTMLOptionElement).value);
    // Empty ("Use Default") plus the two existing keys — never a "9".
    expect(optionValues).toEqual(["", "1", "2"]);
    expect(optionValues).not.toContain("9");
  });

  it("reflects the current route as the selected option", () => {
    renderMatrix({ routeFor: (c) => (c === "Raid" ? 2 : undefined) });
    const select = screen.getByTestId("route-select-Raid") as HTMLSelectElement;
    expect(select.value).toBe("2");
  });

  it("makes no combat-state claim: the player/GSE picks the context out of combat", () => {
    renderMatrix();
    const region = screen.getByTestId("version-routing");
    const text = region.textContent ?? "";
    // Honest framing: out-of-combat selection, not in-fight detection.
    expect(text).toMatch(/out of combat/i);
    expect(text).toMatch(/does not read the fight/i);
    // Never implies the macro reacts to combat state.
    expect(text).not.toMatch(
      /detect|reacts?\b|senses?|buff|cooldown|resource|health|enemies near/i,
    );
  });
});
