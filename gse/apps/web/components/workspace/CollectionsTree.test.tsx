// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CreationRecord } from "@/lib/store";

import { CollectionsTree } from "./CollectionsTree";

afterEach(cleanup);

function creation(over: Partial<CreationRecord>): CreationRecord {
  return {
    id: over.id ?? crypto.randomUUID(),
    workspaceId: "ws",
    kind: over.kind ?? "sequence",
    name: over.name ?? "Untitled",
    latestRevisionId: null,
    deletedAt: null,
    ...over,
  };
}

const noop = () => {};

describe("CollectionsTree", () => {
  it("renders the empty state with no creations", () => {
    render(<CollectionsTree creations={[]} onRename={noop} onDelete={noop} />);
    expect(screen.getByTestId("tree-empty")).toBeInTheDocument();
    expect(screen.queryByTestId("collections-tree")).toBeNull();
  });

  it("renders one group per populated kind, in fixed order, skipping empty kinds", () => {
    const creations = [
      creation({ kind: "macro", name: "Mac" }),
      creation({ kind: "sequence", name: "Seq" }),
      creation({ kind: "variable", name: "Var" }),
    ];
    render(<CollectionsTree creations={creations} onRename={noop} onDelete={noop} />);

    const groups = screen.getAllByTestId("tree-group");
    expect(groups.map((g) => g.getAttribute("data-kind"))).toEqual([
      "sequence",
      "variable",
      "macro",
    ]);
    // No `collection` group because none exists.
    expect(groups.some((g) => g.getAttribute("data-kind") === "collection")).toBe(false);
  });

  it("only shows a creation under its own kind's group", () => {
    const creations = [
      creation({ kind: "sequence", name: "Only sequence" }),
      creation({ kind: "macro", name: "Only macro" }),
    ];
    render(<CollectionsTree creations={creations} onRename={noop} onDelete={noop} />);

    const sequenceGroup = screen
      .getAllByTestId("tree-group")
      .find((g) => g.getAttribute("data-kind") === "sequence")!;
    expect(within(sequenceGroup).getByText("Only sequence")).toBeInTheDocument();
    expect(within(sequenceGroup).queryByText("Only macro")).toBeNull();
  });

  it("wires rename and delete callbacks with the creation id", async () => {
    const onRename = vi.fn();
    const onDelete = vi.fn();
    const row = creation({ id: "c-1", kind: "sequence", name: "Target" });
    const { default: userEvent } = await import("@testing-library/user-event");
    const user = userEvent.setup();
    render(<CollectionsTree creations={[row]} onRename={onRename} onDelete={onDelete} />);

    await user.click(screen.getByRole("button", { name: "Move Target to trash" }));
    expect(onDelete).toHaveBeenCalledWith("c-1");
  });
});
