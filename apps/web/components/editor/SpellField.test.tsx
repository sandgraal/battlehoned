// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { createSpellResolver, CURRENT_GAME_VERSION } from "@gse/wow-data";

import { SpellField } from "./SpellField";

afterEach(cleanup);

// Real 12.1.0 ids (see packages/wow-data spell-resolver tests).
const TEMPLARS_VERDICT = 85256; // unique name → deterministic idOf
const CRUSADER_STRIKE = 35395;
const resolver = createSpellResolver(CURRENT_GAME_VERSION);

/** Wrap SpellField in a stateful parent, mirroring how the block editor holds the id. */
function Harness({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <SpellField fieldId="f" value={value} onIdChange={setValue} />
      <span data-testid="stored-id">{value}</span>
    </>
  );
}

describe("SpellField (M9-01)", () => {
  it("finds a spell by name and stores its id (never the name)", () => {
    render(<Harness initial="" />);
    // Nothing resolved yet.
    expect(screen.queryByTestId("spell-resolved")).toBeNull();
    expect(screen.queryByTestId("spell-unresolved")).toBeNull();

    // Selecting a name from the search (datalist) delivers the full value.
    fireEvent.change(screen.getByTestId("spell-search"), {
      target: { value: "Templar's Verdict" },
    });

    // The block stores the integer id the name maps to, not the name.
    expect(screen.getByTestId("stored-id")).toHaveTextContent(String(TEMPLARS_VERDICT));
    expect(screen.getByTestId("action-payload")).toHaveValue(String(TEMPLARS_VERDICT));
    expect(resolver.idOf("Templar's Verdict")).toBe(TEMPLARS_VERDICT);
  });

  it("shows the resolved name, icon anchor and attribution for a known id", () => {
    render(<Harness initial={String(CRUSADER_STRIKE)} />);

    const resolved = screen.getByTestId("spell-resolved");
    // Resolved name from the version data.
    expect(resolved).toHaveTextContent("Crusader Strike");
    // The icon is drawn by the Wowhead widget over this anchor, keyed by id.
    const link = screen.getByTestId("spell-link");
    expect(link).toHaveAttribute("href", `https://www.wowhead.com/spell=${CRUSADER_STRIKE}`);
    // The icon FileDataID the widget/native client renders is carried through.
    expect(resolved).toHaveAttribute("data-icon-file-id", String(resolver.iconOf(CRUSADER_STRIKE)));
    // Wowhead credit shown near the tooltip-enabled UI.
    expect(resolved).toHaveTextContent(/Wowhead/);
    expect(screen.queryByTestId("spell-unresolved")).toBeNull();
  });

  it("resolves a raw id typed into the id field to a name where known", () => {
    render(<Harness initial="" />);
    fireEvent.change(screen.getByTestId("action-payload"), {
      target: { value: String(TEMPLARS_VERDICT) },
    });
    expect(screen.getByTestId("spell-resolved")).toHaveTextContent("Templar's Verdict");
    expect(screen.getByTestId("stored-id")).toHaveTextContent(String(TEMPLARS_VERDICT));
  });

  it("accepts an unknown id, flags it unresolved, and keeps it (never lost)", () => {
    render(<Harness initial="" />);
    fireEvent.change(screen.getByTestId("action-payload"), {
      target: { value: "999999999" },
    });

    // Kept as entered.
    expect(screen.getByTestId("action-payload")).toHaveValue("999999999");
    expect(screen.getByTestId("stored-id")).toHaveTextContent("999999999");
    // Flagged, not resolved.
    expect(screen.getByTestId("spell-unresolved")).toBeInTheDocument();
    expect(screen.queryByTestId("spell-resolved")).toBeNull();
    expect(resolver.nameOf(999_999_999)).toBeUndefined();
  });

  it("offers the version's spell names as search options", () => {
    render(<Harness initial="" />);
    const options = screen.getByTestId("spell-search-options");
    const values = Array.from(options.querySelectorAll("option")).map((o) =>
      o.getAttribute("value"),
    );
    expect(values).toContain("Templar's Verdict");
    expect(values).toContain("Crusader Strike");
    expect(values.length).toBeGreaterThan(100);
  });
});
