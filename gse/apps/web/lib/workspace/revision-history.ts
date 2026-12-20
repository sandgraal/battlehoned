/**
 * Revision history for one creation (M2-05).
 *
 * A creation's revisions form a tree, not a line: each row links to the
 * `parentRevisionId` it was saved from, and a save pinned to an older parent
 * (a revert, or an AI proposal from an earlier point) forks the tree. This
 * module arranges the stored rows for display — newest first — and marks the
 * two places a flat timeline would mislead: **branch points** where the tree
 * forks, and **dedupe**, where saving content that already exists reuses the
 * existing revision instead of writing a duplicate row.
 *
 * It is strictly read-only over revisions (they are immutable, AGENTS.md); it
 * never writes, and it computes dedupe by `@gse/core`'s `contentHash`, the same
 * identity the store addresses a revision by.
 */
import { contentHash, type GseObject } from "@gse/core";

import type { RevisionRecord } from "@/lib/store";

export interface RevisionHistoryNode {
  revision: RevisionRecord;
  /** Distance from the root of its tree along parent links (root = 0). */
  depth: number;
  /** Ids of revisions in this set whose `parentRevisionId` is this revision. */
  childIds: string[];
  /** No parent, or a parent not present in this set — a tree root. */
  isRoot: boolean;
  /** More than one child: the history forks here. */
  isBranchPoint: boolean;
  /** This revision is the creation's current (`latestRevisionId`). */
  isCurrent: boolean;
}

export interface RevisionHistory {
  /** Newest first: `createdAt` descending, id descending as a stable tiebreak. */
  nodes: RevisionHistoryNode[];
  /** Revision ids that fork (more than one child). */
  branchPointIds: string[];
  /** The creation's current revision id, if it has one. */
  currentId: string | null;
  /**
   * True when the current revision is also the newest by save time. It can be
   * false after a dedupe-revert, where the current pointer stays on an older
   * revision because re-saving its content wrote no new row.
   */
  currentIsNewest: boolean;
}

/**
 * Arrange a creation's revisions for the history view. `latestRevisionId` is
 * the creation's current pointer (`CreationRecord.latestRevisionId`).
 */
export function buildRevisionHistory(
  revisions: readonly RevisionRecord[],
  latestRevisionId: string | null,
): RevisionHistory {
  const byId = new Map(revisions.map((r) => [r.id, r]));

  const childIds = new Map<string, string[]>();
  for (const revision of revisions) childIds.set(revision.id, []);
  for (const revision of revisions) {
    const parentId = revision.parentRevisionId;
    if (parentId !== null && childIds.has(parentId)) {
      childIds.get(parentId)!.push(revision.id);
    }
  }

  const depthOf = (revision: RevisionRecord): number => {
    let depth = 0;
    let current = revision;
    const seen = new Set<string>([current.id]);
    while (current.parentRevisionId !== null) {
      const parent = byId.get(current.parentRevisionId);
      // Parent outside this set (a root here) or a cycle: stop counting.
      if (!parent || seen.has(parent.id)) break;
      seen.add(parent.id);
      depth += 1;
      current = parent;
    }
    return depth;
  };

  const nodes: RevisionHistoryNode[] = revisions
    .map((revision) => {
      const children = childIds.get(revision.id) ?? [];
      const parentPresent =
        revision.parentRevisionId !== null && byId.has(revision.parentRevisionId);
      return {
        revision,
        depth: depthOf(revision),
        childIds: children,
        isRoot: !parentPresent,
        isBranchPoint: children.length > 1,
        isCurrent: revision.id === latestRevisionId,
      };
    })
    .sort((a, b) => {
      // Newest first by save time; when two saves share a timestamp (the store
      // stamps millisecond ISO strings, so rapid saves can collide) a
      // descendant is the newer of the two, so deeper depth sorts first and the
      // chain still reads parent-before-child. Id is a final stable tiebreak.
      const byTime = b.revision.createdAt.localeCompare(a.revision.createdAt);
      if (byTime !== 0) return byTime;
      if (a.depth !== b.depth) return b.depth - a.depth;
      return b.revision.id.localeCompare(a.revision.id);
    });

  const branchPointIds = nodes.filter((n) => n.isBranchPoint).map((n) => n.revision.id);
  const newest = nodes[0];

  return {
    nodes,
    branchPointIds,
    currentId: latestRevisionId,
    currentIsNewest: newest !== undefined && newest.revision.id === latestRevisionId,
  };
}

/**
 * The existing revision a save of `body` would dedupe onto — the store returns
 * this instead of writing a duplicate row (`[creationId+contentHash]` is
 * unique, M2-01). `undefined` when the content is new to this creation. Lets
 * the history view tell a player that content is already in their timeline.
 */
export function findDedupeTarget(
  revisions: readonly RevisionRecord[],
  body: GseObject,
): RevisionRecord | undefined {
  const hash = contentHash(body);
  return revisions.find((r) => r.contentHash === hash);
}
