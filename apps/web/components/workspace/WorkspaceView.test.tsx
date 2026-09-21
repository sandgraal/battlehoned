// @vitest-environment jsdom
import "fake-indexeddb/auto";

import { readFileSync } from "node:fs";
import path from "node:path";

import { decode, type GseObject } from "@gse/core";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import {
  createCreation as storeCreateCreation,
  createWorkspace as storeCreateWorkspace,
  createWorkspaceDatabase,
  saveRevision,
  type WorkspaceDatabase,
} from "@/lib/store";

import { WorkspaceView } from "./WorkspaceView";

afterEach(cleanup);

const FIXTURE = path.resolve(
  import.meta.dirname,
  "../../../../packages/gse-core/fixtures/sequence_62_3307_12.1.0_synthetic.gse3",
);

/** The decoded corpus sequence, optionally with a touched MetaData field. */
function seqBody(author?: string): GseObject {
  const body = decode(readFileSync(FIXTURE, "utf8").trim()).value as Record<string, unknown>;
  if (author !== undefined) {
    const metadata = (body["MetaData"] as Record<string, unknown> | undefined) ?? {};
    body["MetaData"] = { ...metadata, Author: author };
  }
  return body as GseObject;
}

/** Seed a creation with two distinct revisions; returns their ids. */
async function seedTwoRevisions(db: WorkspaceDatabase) {
  const workspace = await storeCreateWorkspace(db);
  const creation = await storeCreateCreation(db, {
    workspaceId: workspace.id,
    kind: "sequence",
    name: "Ret",
  });
  const first = await saveRevision(db, {
    creationId: creation.id,
    body: seqBody("first"),
    gameVersion: "12.1.0",
    gseVersionEmitted: 3300,
    source: "editor",
  });
  const second = await saveRevision(db, {
    creationId: creation.id,
    body: seqBody("second"),
    gameVersion: "12.1.0",
    gseVersionEmitted: 3300,
    source: "editor",
  });
  return { creationId: creation.id, firstId: first.revision.id, secondId: second.revision.id };
}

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

  it("restores an older revision as the new current one from the history panel", async () => {
    const user = userEvent.setup();
    dbCounter += 1;
    const db = createWorkspaceDatabase(`ws-view-restore-${Date.now()}-${dbCounter}`);
    const { creationId, firstId, secondId } = await seedTwoRevisions(db);

    render(<WorkspaceView makeDb={() => db} />);
    await screen.findByText("Ret");

    // The current revision starts as the newest (second) save.
    expect((await db.creations.get(creationId))?.latestRevisionId).toBe(secondId);

    await user.click(screen.getByRole("button", { name: "Revision history for Ret" }));
    const panel = await screen.findByTestId("revision-history");

    // Restore the older revision (first). Its row carries the restore control;
    // the current one does not.
    await user.click(
      within(panel).getByRole("button", { name: `Restore revision #${firstId.slice(0, 8)}` }),
    );

    // The store moved the current pointer to the older revision — no new row.
    await waitFor(async () => {
      expect((await db.creations.get(creationId))?.latestRevisionId).toBe(firstId);
    });
    expect(await db.revisions.where("creationId").equals(creationId).count()).toBe(2);

    // The current badge now sits on the restored (older) revision's row.
    await waitFor(() => {
      const currentBadge = within(screen.getByTestId("revision-history")).getByTestId(
        "badge-current",
      );
      const row = currentBadge.closest("[data-revision-id]");
      expect(row?.getAttribute("data-revision-id")).toBe(firstId);
    });
  });

  it("exports a specific older revision from the history panel", async () => {
    const user = userEvent.setup();
    dbCounter += 1;
    const db = createWorkspaceDatabase(`ws-view-export-rev-${Date.now()}-${dbCounter}`);
    const { firstId } = await seedTwoRevisions(db);

    render(<WorkspaceView makeDb={() => db} />);
    await screen.findByText("Ret");

    await user.click(screen.getByRole("button", { name: "Revision history for Ret" }));
    const panel = await screen.findByTestId("revision-history");

    await user.click(
      within(panel).getByRole("button", { name: `Export revision #${firstId.slice(0, 8)}` }),
    );

    // The export panel opens, titled for the chosen revision, and produces a string.
    const exportPanel = await screen.findByTestId("export-panel");
    expect(
      within(exportPanel).getByText(new RegExp(`revision #${firstId.slice(0, 8)}`)),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(within(exportPanel).getByTestId("export-string")).toBeInTheDocument();
    });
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

  it("restores the wizard's last spec/level/habits from local storage on reopen (M9-05)", async () => {
    const user = userEvent.setup();
    dbCounter += 1;
    const name = `ws-view-prefs-${Date.now()}-${dbCounter}`;
    // Fresh Dexie instances sharing the one underlying IndexedDB, so a remount
    // reads what the first session wrote — the real "close the app and reopen".
    const first = render(<WorkspaceView makeDb={() => createWorkspaceDatabase(name)} />);
    await screen.findByTestId("tree-empty");

    await user.click(screen.getByTestId("wizard-launch"));
    await screen.findByTestId("wizard-modal");
    await user.clear(screen.getByTestId("wizard-level"));
    await user.type(screen.getByTestId("wizard-level"), "55");
    await user.click(screen.getByTestId("wizard-habit-pet"));

    // Wait until the preference has actually landed in IndexedDB.
    const probe = createWorkspaceDatabase(name);
    await waitFor(async () => {
      const prefs = await probe.preferences.get("local");
      expect(prefs?.wizard?.level).toBe(55);
      expect(prefs?.wizard?.habits.pet).toBe(true);
    });

    // Reopen the app: unmount and mount a fresh view on the same database.
    first.unmount();
    render(<WorkspaceView makeDb={() => createWorkspaceDatabase(name)} />);
    await screen.findByTestId("tree-empty");
    await user.click(screen.getByTestId("wizard-launch"));
    await screen.findByTestId("wizard-modal");

    await waitFor(() => {
      expect(screen.getByTestId("wizard-level")).toHaveValue(55);
    });
    expect((screen.getByTestId("wizard-habit-pet") as HTMLInputElement).checked).toBe(true);
  });

  it("offers no saved characters on a fresh install and does not crash (M9-05)", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await screen.findByTestId("tree-empty");
    await user.click(screen.getByTestId("wizard-launch"));
    await screen.findByTestId("wizard-modal");
    // No roster yet: the saved-characters list is simply absent.
    expect(screen.queryByTestId("wizard-roster")).not.toBeInTheDocument();
  });
});
