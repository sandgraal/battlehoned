// @vitest-environment jsdom
import "fake-indexeddb/auto";

import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { findCombatStateClaims } from "@/lib/ai/honesty";
import { createMacroDatabase } from "@/lib/macros/db";
import { MACRO_CHARACTER_LIMIT } from "@/lib/macros/types";

import { PlainMacroBuilder } from "./PlainMacroBuilder";

afterEach(cleanup);

let dbCounter = 0;
function renderBuilder() {
  dbCounter += 1;
  const name = `macro-builder-test-${Date.now()}-${dbCounter}`;
  return render(<PlainMacroBuilder makeDb={() => createMacroDatabase(name)} />);
}

async function fillBody(user: ReturnType<typeof userEvent.setup>, text: string) {
  // Paste rather than type: macro text is full of `[` and `{`, which
  // userEvent.type reads as special-key descriptors.
  const body = screen.getByTestId("macro-body");
  await user.clear(body);
  await user.click(body);
  await user.paste(text);
}

describe("PlainMacroBuilder", () => {
  it("starts with an empty macro list", async () => {
    renderBuilder();
    expect(await screen.findByTestId("macros-empty")).toBeInTheDocument();
  });

  it("creates a macro that appears in the list", async () => {
    const user = userEvent.setup();
    renderBuilder();
    await screen.findByTestId("macros-empty");

    await user.type(screen.getByTestId("macro-name"), "Mouseover heal");
    await fillBody(user, "#showtooltip\n/cast [@mouseover,help][@target] Flash Heal");
    await user.click(screen.getByTestId("macro-save"));

    const row = await screen.findByTestId("macro-row");
    expect(within(row).getByText("Mouseover heal")).toBeInTheDocument();
    expect(screen.queryByTestId("macros-empty")).not.toBeInTheDocument();
  });

  it("edits a macro in place", async () => {
    const user = userEvent.setup();
    renderBuilder();
    await screen.findByTestId("macros-empty");

    await user.type(screen.getByTestId("macro-name"), "Interrupt");
    await fillBody(user, "/cast Kick");
    await user.click(screen.getByTestId("macro-save"));

    await user.click(await screen.findByTestId("macro-edit"));
    await fillBody(user, "/cast Counterspell");
    await user.click(screen.getByTestId("macro-save"));

    const row = await screen.findByTestId("macro-row");
    await waitFor(() => expect(within(row).getByText(/Counterspell/)).toBeInTheDocument());
    // Still one macro — an edit, not a new row.
    expect(screen.getAllByTestId("macro-row")).toHaveLength(1);
  });

  it("deletes a macro", async () => {
    const user = userEvent.setup();
    renderBuilder();
    await screen.findByTestId("macros-empty");

    await user.type(screen.getByTestId("macro-name"), "Temp");
    await fillBody(user, "/cast X");
    await user.click(screen.getByTestId("macro-save"));

    await user.click(await screen.findByTestId("macro-delete"));
    expect(await screen.findByTestId("macros-empty")).toBeInTheDocument();
  });

  it("flags an unknown command as a syntax error", async () => {
    const user = userEvent.setup();
    renderBuilder();
    await screen.findByTestId("macros-empty");

    await fillBody(user, "/foobar something");
    const findings = await screen.findByTestId("macro-findings");
    expect(within(findings).getByText(/E_UNKNOWN_COMMAND/)).toBeInTheDocument();
  });

  it("flags the 255-character limit and disables save", async () => {
    const user = userEvent.setup();
    renderBuilder();
    await screen.findByTestId("macros-empty");

    await user.type(screen.getByTestId("macro-name"), "Too long");
    const body = screen.getByTestId("macro-body");
    await user.clear(body);
    // Paste is far faster than typing 256 characters one key at a time.
    await user.click(body);
    await user.paste("/cast " + "A".repeat(MACRO_CHARACTER_LIMIT));

    const findings = await screen.findByTestId("macro-findings");
    expect(within(findings).getByText(/E_MACRO_255/)).toBeInTheDocument();
    expect(screen.getByTestId("macro-save")).toBeDisabled();
  });

  it("inserts a helper snippet into the body", async () => {
    const user = userEvent.setup();
    renderBuilder();
    await screen.findByTestId("macros-empty");

    const body = screen.getByTestId("macro-body") as HTMLTextAreaElement;
    await user.clear(body);
    await user.click(screen.getByTestId("helper-castsequence"));
    expect(body.value).toContain("/castsequence");
  });

  it("shows a combat-state honesty note that passes the honesty lint", async () => {
    renderBuilder();
    const note = await screen.findByTestId("macro-honesty-note");
    expect(findCombatStateClaims(note.textContent ?? "")).toEqual([]);
  });
});
