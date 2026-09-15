// @vitest-environment jsdom
import "fake-indexeddb/auto";

import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { createWorkspaceDatabase } from "@/lib/store";

import { WorkspaceView } from "./WorkspaceView";

afterEach(cleanup);

let dbCounter = 0;
function renderWorkspace() {
  dbCounter += 1;
  const name = `ws-view-test-${Date.now()}-${dbCounter}`;
  return render(<WorkspaceView makeDb={() => createWorkspaceDatabase(name)} />);
}

async function createCreation(
  user: ReturnType<typeof userEvent.setup>,
  kind: string,
  name: string,
) {
  await user.selectOptions(screen.getByTestId("create-kind"), kind);
  await user.clear(screen.getByTestId("create-name"));
  await user.type(screen.getByTestId("create-name"), name);
  await user.click(screen.getByTestId("create-submit"));
}

describe("WorkspaceView", () => {
  it("shows the empty state before anything is created", async () => {
    renderWorkspace();
    expect(await screen.findByTestId("tree-empty")).toBeInTheDocument();
  });

  it("creates a creation that appears in the tree", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await screen.findByTestId("tree-empty");

    await createCreation(user, "sequence", "Ret single-target");

    const row = await screen.findByText("Ret single-target");
    expect(row).toBeInTheDocument();
    expect(screen.queryByTestId("tree-empty")).not.toBeInTheDocument();
  });

  it("groups creations by kind", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await screen.findByTestId("tree-empty");

    await createCreation(user, "macro", "A macro");
    await screen.findByText("A macro");
    await createCreation(user, "sequence", "A sequence");
    await screen.findByText("A sequence");

    const groups = await screen.findAllByTestId("tree-group");
    const kinds = groups.map((g) => g.getAttribute("data-kind"));
    // Fixed render order: sequences before macros, regardless of creation order.
    expect(kinds).toEqual(["sequence", "macro"]);

    const sequenceGroup = groups.find((g) => g.getAttribute("data-kind") === "sequence")!;
    expect(within(sequenceGroup).getByText("A sequence")).toBeInTheDocument();
    expect(within(sequenceGroup).queryByText("A macro")).not.toBeInTheDocument();
  });

  it("renames a creation in place", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await screen.findByTestId("tree-empty");

    await createCreation(user, "sequence", "Old name");
    await screen.findByText("Old name");

    await user.click(screen.getByRole("button", { name: "Rename Old name" }));
    const input = screen.getByLabelText("New name for Old name");
    await user.clear(input);
    await user.type(input, "New name");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("New name")).toBeInTheDocument();
    expect(screen.queryByText("Old name")).not.toBeInTheDocument();
  });

  it("soft-deletes a creation, hiding it, then restores it", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await screen.findByTestId("tree-empty");

    await createCreation(user, "variable", "Doomed");
    await screen.findByText("Doomed");

    await user.click(screen.getByRole("button", { name: "Move Doomed to trash" }));

    // Hidden from the active tree, shown in the trash.
    await waitFor(() => {
      const tree = screen.queryByTestId("collections-tree");
      expect(tree).toBeNull();
    });
    const trash = await screen.findByTestId("trash");
    expect(within(trash).getByText("Doomed")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Restore Doomed" }));

    // Back in the tree, gone from the trash.
    await screen.findByTestId("collections-tree");
    expect(
      within(await screen.findByTestId("collections-tree")).getByText("Doomed"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("trash")).toBeNull();
  });

  it("opens the revision history/diff view from a creation's History control", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await screen.findByTestId("tree-empty");

    await createCreation(user, "sequence", "Ret");
    await screen.findByText("Ret");

    expect(screen.queryByTestId("revision-history")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Revision history for Ret" }));

    const panel = await screen.findByTestId("revision-history");
    expect(within(panel).getByText("History — Ret")).toBeInTheDocument();
    // A creation with no saved revisions yet shows the history empty state.
    expect(await screen.findByTestId("revision-history-empty")).toBeInTheDocument();
  });

  it("keeps the create button disabled until a name is entered", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await screen.findByTestId("tree-empty");

    const submit = screen.getByTestId("create-submit");
    expect(submit).toBeDisabled();

    await user.type(screen.getByTestId("create-name"), "Something");
    expect(submit).toBeEnabled();
  });

  it("builds a rotation in the wizard and saves it as a new wizard revision", async () => {
    const user = userEvent.setup();
    dbCounter += 1;
    const db = createWorkspaceDatabase(`ws-view-wizard-${Date.now()}-${dbCounter}`);
    render(<WorkspaceView makeDb={() => db} />);
    await screen.findByTestId("tree-empty");

    // Launch the wizard, generate the default bundle (Paladin / Retribution 70).
    await user.click(screen.getByTestId("wizard-launch"));
    await screen.findByTestId("wizard-modal");
    await user.click(screen.getByTestId("wizard-generate"));
    await screen.findByTestId("wizard-preview");

    // Save it; the modal confirms and the creation appears in the tree.
    await user.click(screen.getByTestId("wizard-save"));
    await screen.findByTestId("wizard-saved");

    await waitFor(() => {
      expect(
        within(screen.getByTestId("collections-tree")).getByText(/AIO Retribution Paladin 70/),
      ).toBeInTheDocument();
    });

    // The store holds exactly one immutable revision, sourced from the wizard.
    const revisions = await db.revisions.toArray();
    expect(revisions).toHaveLength(1);
    const [saved] = revisions;
    expect(saved!.source).toBe("wizard");
    expect(saved!.gameVersion).toBe("12.1.0");
    expect((saved!.body as { MetaData: { SpecID: number } }).MetaData.SpecID).toBe(70);
  });
});
