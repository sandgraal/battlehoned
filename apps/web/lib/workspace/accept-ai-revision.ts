/**
 * Accepting an AI-proposed revision (M5-04): the one client-side path from a
 * `POST /api/ai/revise` response to a stored revision.
 *
 * The route applies nothing; the player decides here. Accepting is a save of
 * a **new immutable revision** (`saveRevision`, M2-01/M2-05) with
 * `source: "ai"` and the structured note the route composed from the in-game
 * report and its grounding — the existing revision is never touched, and the
 * history shows the accepted proposal as a child of the revision it was
 * proposed against.
 *
 * The response is data that crossed the wire, so it is re-checked before it
 * is written: `applied` must be `false`, the proposal must be `valid`, the
 * revision is re-parsed with `@gse/core`'s `SequenceSchema` and re-run
 * through `validate()` at the reported level. A proposal that fails any of
 * these throws and writes nothing. No text from the response is executed,
 * fetched or used as a path; the note is stored as the free-text note the
 * revision model already has.
 */
import {
  EMITTED_GSE_VERSION,
  parseWithFindings,
  type Sequence,
  SequenceSchema,
  validate,
  type ValidationContext,
} from "@gse/core";
import { createSpellResolver, hasGameVersion } from "@gse/wow-data";

import type { LibraryResponse } from "@/lib/ai/library-handler";
import type { ReviseResponse } from "@/lib/ai/revise-handler";
import { saveRevision, type SaveRevisionResult, type WorkspaceDatabase } from "@/lib/store";

/**
 * The two responses that carry an acceptable AI proposal: the M5-04 feedback
 * loop (`revise`) and the M5-06 imported-macro critique (`library`). Both
 * share the `applied`/`proposal`/`accept` shape this module re-checks.
 */
export type AcceptableAiResponse = ReviseResponse | LibraryResponse;

export interface AcceptAiRevisionInput {
  creationId: string;
  /** The `/api/ai/revise` or `/api/ai/library` response the player accepted. */
  response: AcceptableAiResponse;
  /**
   * The revision the proposal was made against. Defaults to the creation's
   * current `latestRevisionId`; pin it when the player revised an older
   * revision so the history forks there.
   */
  parentRevisionId?: string | null;
}

/** Thrown when a response cannot be accepted. The message names the reason; nothing was written. */
export class UnacceptableRevisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnacceptableRevisionError";
  }
}

/**
 * Re-check the proposal and return the revision to save. Exported so a UI
 * can enable its accept button only for a response that will be accepted.
 */
export function acceptableRevision(response: AcceptableAiResponse): {
  revision: Sequence;
  note: string;
  gameVersion: string;
} {
  if ((response.kind !== "revise" && response.kind !== "library") || response.applied !== false) {
    throw new UnacceptableRevisionError("not an unapplied revise or library response");
  }
  const { proposal, accept } = response;
  if (proposal === null || proposal.status !== "valid" || accept === null) {
    throw new UnacceptableRevisionError(
      proposal === null
        ? "the model made no proposal"
        : `the proposal is ${proposal.status}; only a valid proposal can be accepted`,
    );
  }
  if (accept.source !== "ai" || accept.verify !== true) {
    throw new UnacceptableRevisionError("the proposal is not marked as an AI revision to verify");
  }
  if (!hasGameVersion(accept.gameVersion)) {
    throw new UnacceptableRevisionError(
      "the proposal names a game version this app has no data for",
    );
  }

  let revision: Sequence;
  try {
    revision = parseWithFindings(SequenceSchema, proposal.revision).value;
  } catch {
    throw new UnacceptableRevisionError("the proposed revision is not a sequence model");
  }
  const knownSpells =
    accept.specId === null
      ? undefined
      : createSpellResolver(accept.gameVersion).knownAt(accept.specId, accept.level);
  const context: ValidationContext = {
    gameVersion: accept.gameVersion,
    level: accept.level,
    ...(knownSpells === undefined ? {} : { knownSpells }),
  };
  const report = validate(revision, { ...context, source: "ai" });
  if (report.errors.length > 0) {
    throw new UnacceptableRevisionError(
      `the proposed revision fails the validator: ${report.errors.map((f) => f.ruleId).join(", ")}`,
    );
  }
  return { revision, note: accept.note, gameVersion: accept.gameVersion };
}

/**
 * Save the accepted proposal as a new revision of `creationId`. Returns the
 * store's result; `deduped` is `true` when the identical content already
 * existed as a revision of this creation (no row written).
 *
 * @throws UnacceptableRevisionError when the response cannot be accepted; nothing is written.
 */
export async function acceptAiRevision(
  db: WorkspaceDatabase,
  input: AcceptAiRevisionInput,
): Promise<SaveRevisionResult> {
  const { revision, note, gameVersion } = acceptableRevision(input.response);
  return saveRevision(db, {
    creationId: input.creationId,
    body: revision,
    gameVersion,
    gseVersionEmitted: EMITTED_GSE_VERSION,
    source: "ai",
    note,
    ...(input.parentRevisionId === undefined ? {} : { parentRevisionId: input.parentRevisionId }),
  });
}
