/**
 * Workspace export/import as a single JSON file (M2-01,
 * `docs/IMPLEMENTATION_PLAN.md` §9). This is the offline "take my work with me"
 * path; cloud sync is a separate, optional M6 feature.
 *
 * Import is treated as **untrusted input**: the envelope is parsed with Zod
 * before anything touches the database, but a revision's `body` is passed
 * through verbatim — every unknown key is preserved, never reshaped (AGENTS.md,
 * "Unknown fields are preserved"). Import is idempotent: records are written by
 * primary key, so re-importing the same file changes nothing, and the unique
 * `[creationId+contentHash]` index still dedupes identical revisions.
 */
import { z } from "zod";

import type { WorkspaceDatabase } from "./db";
import type { CreationRecord, GseBody, RevisionRecord, WorkspaceRecord } from "./types";

/** The current on-disk shape. Bump when the envelope changes. */
export const WORKSPACE_EXPORT_FORMAT = 1 as const;

export interface WorkspaceExport {
  formatVersion: typeof WORKSPACE_EXPORT_FORMAT;
  exportedAt: string;
  workspace: WorkspaceRecord;
  creations: CreationRecord[];
  revisions: RevisionRecord[];
}

const workspaceSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["local", "claimed"]),
  createdAt: z.string().min(1),
});

const creationSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  kind: z.enum(["sequence", "collection", "variable", "macro"]),
  name: z.string(),
  latestRevisionId: z.string().min(1).nullable(),
  deletedAt: z.string().min(1).nullable(),
});

// `body` is preserved verbatim: it must be a non-null object (a decoded GSE
// model), but its keys are not modelled here so nothing is dropped on import.
const gseBody = z.custom<GseBody>(
  (value) => typeof value === "object" && value !== null && !Array.isArray(value),
  { message: "revision body must be a decoded GSE model object" },
);

const revisionSchema = z.object({
  id: z.string().min(1),
  creationId: z.string().min(1),
  parentRevisionId: z.string().min(1).nullable(),
  contentHash: z.string().min(1),
  body: gseBody,
  gameVersion: z.string().min(1),
  gseVersionEmitted: z.number().int(),
  note: z.string(),
  source: z.enum(["editor", "wizard", "ai", "import"]),
  createdAt: z.string().min(1),
});

export const workspaceExportSchema = z.object({
  formatVersion: z.literal(WORKSPACE_EXPORT_FORMAT),
  exportedAt: z.string().min(1),
  workspace: workspaceSchema,
  creations: z.array(creationSchema),
  revisions: z.array(revisionSchema),
});

/** Gather a whole workspace — its creations and their revisions — for export. */
export async function exportWorkspace(
  db: WorkspaceDatabase,
  workspaceId: string,
): Promise<WorkspaceExport> {
  return db.transaction("r", db.workspaces, db.creations, db.revisions, async () => {
    const workspace = await db.workspaces.get(workspaceId);
    if (!workspace) {
      throw new Error(`exportWorkspace: unknown workspace ${workspaceId}`);
    }
    const creations = await db.creations.where("workspaceId").equals(workspaceId).toArray();
    const creationIds = new Set(creations.map((c) => c.id));
    const revisions = (await db.revisions.toArray()).filter((r) => creationIds.has(r.creationId));
    return {
      formatVersion: WORKSPACE_EXPORT_FORMAT,
      exportedAt: new Date().toISOString(),
      workspace,
      creations,
      revisions,
    };
  });
}

/** Serialise an export to a JSON string suitable for a downloaded file. */
export async function exportWorkspaceJson(
  db: WorkspaceDatabase,
  workspaceId: string,
): Promise<string> {
  return JSON.stringify(await exportWorkspace(db, workspaceId), null, 2);
}

export interface ImportResult {
  workspaceId: string;
  creations: number;
  revisions: number;
}

/**
 * Import a workspace from parsed JSON (or a JSON string). Validates the
 * envelope, then upserts every record by primary key inside one transaction.
 *
 * @throws z.ZodError if the input does not match the export schema.
 */
export async function importWorkspace(db: WorkspaceDatabase, data: unknown): Promise<ImportResult> {
  const parsed = workspaceExportSchema.parse(
    typeof data === "string" ? (JSON.parse(data) as unknown) : data,
  );

  await db.transaction("rw", db.workspaces, db.creations, db.revisions, async () => {
    await db.workspaces.put(parsed.workspace);
    await db.creations.bulkPut(parsed.creations);
    await db.revisions.bulkPut(parsed.revisions);
  });

  return {
    workspaceId: parsed.workspace.id,
    creations: parsed.creations.length,
    revisions: parsed.revisions.length,
  };
}
