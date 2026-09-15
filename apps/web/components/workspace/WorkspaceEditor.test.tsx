// @vitest-environment jsdom
import "fake-indexeddb/auto";

import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import type { Sequence } from "@gse/core";

import { createWorkspaceDatabase, listRevisions } from "@/lib/store";
import type { WorkspaceDatabase } from "@/lib/store";

import { WorkspaceView } from "./WorkspaceView";

afterEach(cleanup);

let counter = 0;
function renderWithSharedDb() {
  counter += 1;
  const name = `ws-editor-${Date.now()}-${counter}`;
  let db: WorkspaceDatabase | null = null;
  render(
    <WorkspaceView
      makeDb={() => {
        db = createWorkspaceDatabase(name);
        return db;
      }}
    />,
  );
  return () => db!;
}

async function createSequence(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.selectOptions(screen.getByTestId("create-kind"), "sequence");
  await user.clear(screen.getByTestId("create-name"));
  await user.type(screen.getByTestId("create-name"), name);
  await user.click(screen.getByTestId("create-submit"));
}

describe("WorkspaceView → block editor seam", () => {
  it("opens a sequence, edits it, and saves each edit as a new immutable revision", async () => {
    const user = userEvent.setup();
    const getDb = renderWithSharedDb();
    await screen.findByTestId("tree-empty");

    await createSequence(user, "Ret");
    await user.click(await screen.findByTestId("creation-name"));

    // The editor opens on the seeded sequence.
    await screen.findByText(/No blocks yet/i);

    // Add an Action, set its spell, save the first revision.
    await user.selectOptions(screen.getAllByTestId("add-block-type")[0]!, "Action");
    await user.click(screen.getAllByTestId("add-block")[0]!);
    const payload = screen.getByTestId("action-payload");
    await user.clear(payload);
    await user.type(payload, "100");
    await user.click(screen.getByTestId("editor-save"));
    await screen.findByTestId("save-status");

    // Edit the same block and save a second revision.
    await user.clear(screen.getByTestId("action-payload"));
    await user.type(screen.getByTestId("action-payload"), "200");
    await user.click(screen.getByTestId("editor-save"));
    await waitFor(() => expect(screen.getByTestId("save-status")).toBeInTheDocument());

    const db = getDb();
    const creation = (await db.creations.toArray())[0]!;
    const revisions = await listRevisions(db, creation.id);
    // Two immutable revisions; the first is unchanged by the second save.
    expect(revisions).toHaveLength(2);
    const first = revisions[0]!.body as Sequence;
    const second = revisions[1]!.body as Sequence;
    expect((first.Versions["1"]!.Actions?.[0] as Record<string, unknown>).spell).toBe(100);
    expect((second.Versions["1"]!.Actions?.[0] as Record<string, unknown>).spell).toBe(200);
    expect(revisions[1]!.parentRevisionId).toBe(revisions[0]!.id);
    expect(revisions[1]!.source).toBe("editor");
  });

  it("shows a placeholder for a non-sequence creation and leaves it untouched", async () => {
    const user = userEvent.setup();
    renderWithSharedDb();
    await screen.findByTestId("tree-empty");

    await createSequence(user, "placeholder-check");
    // Create a macro instead and open it.
    await user.selectOptions(screen.getByTestId("create-kind"), "macro");
    await user.clear(screen.getByTestId("create-name"));
    await user.type(screen.getByTestId("create-name"), "A macro");
    await user.click(screen.getByTestId("create-submit"));

    // Wait for the macro row to render before locating its group; otherwise
    // `findAllByTestId` can resolve on the pre-existing sequence group alone.
    await screen.findByText("A macro");
    const macroGroup = (await screen.findAllByTestId("tree-group")).find(
      (g) => g.getAttribute("data-kind") === "macro",
    )!;
    await user.click(within(macroGroup).getByTestId("creation-name"));

    expect(await screen.findByTestId("editor-unsupported")).toBeInTheDocument();
  });
});
