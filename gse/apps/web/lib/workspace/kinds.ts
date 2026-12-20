/**
 * UI labels for the four creation kinds (`docs/IMPLEMENTATION_PLAN.md` §5).
 * These are interface strings for grouping and buttons — not game data — so
 * they live here rather than in `@gse/wow-data`. The order is the order the
 * collections tree renders its groups in.
 */
import type { CreationKind } from "@/lib/store";

export interface KindMeta {
  kind: CreationKind;
  /** Singular label, e.g. for the "New sequence" button. */
  singular: string;
  /** Plural label, used as the tree group heading. */
  plural: string;
  /** One-line description of what the kind is, shown as group help text. */
  description: string;
}

/** Render order for the tree groups and the create menu. */
export const CREATION_KINDS: readonly CreationKind[] = [
  "sequence",
  "collection",
  "variable",
  "macro",
] as const;

export const KIND_META: Record<CreationKind, KindMeta> = {
  sequence: {
    kind: "sequence",
    singular: "Sequence",
    plural: "Sequences",
    description: "A one-button macro that advances one step per click.",
  },
  collection: {
    kind: "collection",
    singular: "Collection",
    plural: "Collections",
    description: "A group of sequences exported together.",
  },
  variable: {
    kind: "variable",
    singular: "Variable",
    plural: "Variables",
    description: "A reusable value referenced by sequences.",
  },
  macro: {
    kind: "macro",
    singular: "Macro",
    plural: "Macros",
    description: "A plain macro stored alongside your sequences.",
  },
};
