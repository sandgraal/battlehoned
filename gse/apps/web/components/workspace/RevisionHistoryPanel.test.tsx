// @vitest-environment jsdom
import { contentHash } from "@gse/core";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CreationRecord, RevisionRecord } from "@/lib/store";
import { fixtureBody } from "@/lib/store/test-support";

import { RevisionHistoryPanel } from "./RevisionHistoryPanel";

afterEach(cleanup);

function creation(over: Partial<CreationRecord> = {}): CreationRecord {
  return {
    id: over.id ?? "creation-1",
    workspaceId: "ws",
    kind: "sequence",
    name: over.name ?? "Ret",
    latestRevisionId: over.latestRevisionId ?? null,
    deletedAt: null,
    ...over,
  };
}

function revision(over: Partial<RevisionRecord> & { id: string; body: RevisionRecord["body"] }) {
  const record: RevisionRecord = {
    id: over.id,
    creationId: "creation-1",
    parentRevisionId: over.parentRevisionId ?? null,
    contentHash: contentHash(over.body),
    body: over.body,
    gameVersion: over.gameVersion ?? "12.1.0",
    gseVersionEmitted: 3300,
    note: over.note ?? "",
    source: over.source ?? "editor",
    createdAt: over.createdAt ?? "2026-09-15T00:00:00.000Z",
  };
  return record;
}

/** Two revisions: the second changes a known field and an unknown one. */
function twoRevisions(): { revisions: RevisionRecord[]; latestId: string } {
  const first = structuredClone(fixtureBody()) as Record<string, unknown>;
  (first["MetaData"] as Record<string, unknown>)["Wobble"] = "kept";
  const second = structuredClone(first);
  const secondMeta = second["MetaData"] as Record<string, unknown>;
  secondMeta["Author"] = "New Author";
  delete secondMeta["Wobble"]; // an unknown field removed — must still show up

  const r1 = revision({
    id: "rev-1",
    body: first as RevisionRecord["body"],
    createdAt: "2026-09-15T00:00:01.000Z",
    source: "import",
  });
  const r2 = revision({
    id: "rev-2",
    body: second as RevisionRecord["body"],
    parentRevisionId: "rev-1",
    createdAt: "2026-09-15T00:00:02.000Z",
    note: "renamed the author",
  });
  return { revisions: [r1, r2], latestId: "rev-2" };
}

describe("RevisionHistoryPanel", () => {
  it("renders the parent-linked timeline newest first with badges", async () => {
    const { revisions, latestId } = twoRevisions();
    render(
      <RevisionHistoryPanel
        creation={creation({ latestRevisionId: latestId })}
        loadRevisions={() => Promise.resolve(revisions)}
        onRestore={() => {}}
        onExport={() => {}}
        onClose={() => {}}
      />,
    );

    const timeline = await screen.findByTestId("revision-timeline");
    const entries = within(timeline).getAllByTestId("revision-entry");
    expect(entries.map((e) => e.getAttribute("data-revision-id"))).toEqual(["rev-2", "rev-1"]);

    // Newest is current; oldest is the first save (root).
    expect(within(entries[0]!).getByTestId("badge-current")).toBeInTheDocument();
    expect(within(entries[1]!).getByTestId("badge-root")).toBeInTheDocument();
  });

  it("shows a structural diff with a changed field and a preserved unknown field", async () => {
    const { revisions, latestId } = twoRevisions();
    render(
      <RevisionHistoryPanel
        creation={creation({ latestRevisionId: latestId })}
        loadRevisions={() => Promise.resolve(revisions)}
        onRestore={() => {}}
        onExport={() => {}}
        onClose={() => {}}
      />,
    );

    const changes = await screen.findByTestId("diff-changes");
    const rows = within(changes).getAllByTestId("diff-change");
    const paths = rows.map((r) => r.getAttribute("data-path"));
    expect(paths).toContain("MetaData.Author");
    expect(paths).toContain("MetaData.Wobble");

    const wobble = rows.find((r) => r.getAttribute("data-path") === "MetaData.Wobble")!;
    expect(within(wobble).getByTestId("badge-unknown-field")).toBeInTheDocument();
  });

  it("shows the empty state when a creation has no revisions", async () => {
    render(
      <RevisionHistoryPanel
        creation={creation()}
        loadRevisions={() => Promise.resolve([])}
        onRestore={() => {}}
        onExport={() => {}}
        onClose={() => {}}
      />,
    );
    expect(await screen.findByTestId("revision-history-empty")).toBeInTheDocument();
  });

  it("restores an older, non-current revision and exports a chosen revision", async () => {
    const user = userEvent.setup();
    const onRestore = vi.fn(() => Promise.resolve());
    const onExport = vi.fn();
    const { revisions, latestId } = twoRevisions();
    render(
      <RevisionHistoryPanel
        creation={creation({ latestRevisionId: latestId })}
        loadRevisions={() => Promise.resolve(revisions)}
        onRestore={onRestore}
        onExport={onExport}
        onClose={() => {}}
      />,
    );

    const timeline = await screen.findByTestId("revision-timeline");
    const entries = within(timeline).getAllByTestId("revision-entry");
    const current = entries[0]!; // rev-2 (current)
    const older = entries[1]!; // rev-1 (older)

    // The current revision offers no restore (it is already current); the older one does.
    expect(within(current).queryByTestId("restore-revision")).toBeNull();
    await user.click(within(older).getByTestId("restore-revision"));
    expect(onRestore).toHaveBeenCalledWith("rev-1");

    // Every revision can be exported on its own.
    await user.click(within(current).getByTestId("export-revision"));
    expect(onExport.mock.calls[0]![0].id).toBe("rev-2");
  });

  it("recomputes the diff when the compared revisions change", async () => {
    const user = userEvent.setup();
    const { revisions, latestId } = twoRevisions();
    render(
      <RevisionHistoryPanel
        creation={creation({ latestRevisionId: latestId })}
        loadRevisions={() => Promise.resolve(revisions)}
        onRestore={() => {}}
        onExport={() => {}}
        onClose={() => {}}
      />,
    );

    await screen.findByTestId("diff-changes");
    // Point both sides at the same revision — the diff collapses to identical.
    await user.selectOptions(screen.getByTestId("diff-from"), "rev-2");
    await waitFor(() => expect(screen.getByTestId("diff-identical")).toBeInTheDocument());
  });

  it("closes via the close control", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <RevisionHistoryPanel
        creation={creation()}
        loadRevisions={() => Promise.resolve([])}
        onRestore={() => {}}
        onExport={() => {}}
        onClose={onClose}
      />,
    );
    await screen.findByTestId("revision-history-empty");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
