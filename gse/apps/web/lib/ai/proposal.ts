import {
  decode,
  encode,
  parseWithFindings,
  type Finding,
  type SchemaFinding,
  type Sequence,
  SequenceSchema,
  type ValidationContext,
  type ValidationReport,
  validate,
} from "@gse/core";
import { z } from "zod";

/**
 * The proposal gate (M5-02; plan §8 "output contract").
 *
 * A model's `propose_revision` argument is untrusted input. It becomes a
 * {@link Proposal} only by passing, in order: the Zod argument schema, the
 * `@gse/core` `SequenceSchema` (unknown keys preserved, own `__proto__` keys
 * dropped with a finding, non-integer `Versions` keys refused), the validator,
 * and a real encode → decode round trip through the codec. What comes out is
 * data the player is shown and may accept in the UI (a new revision with
 * `source: "ai"`). Nothing here, and nothing in the routes, applies a proposal:
 * `applied` is a literal `false` on every proposal so the contract is visible
 * in the JSON.
 *
 * The export string is included only when the validator reports no errors —
 * nothing reaches a copy button without passing the encoder and the validator
 * (AGENTS.md, first hard invariant).
 */

export const MAX_RATIONALE_CHARS = 4000;
export const MAX_FINDINGS_ADDRESSED = 50;

/** The `propose_revision` tool's arguments, as the model must supply them. */
export const ProposeRevisionArgsSchema = z.object({
  revision: z.unknown(),
  rationale: z.string().max(MAX_RATIONALE_CHARS).default(""),
  findingsAddressed: z.array(z.string().max(200)).max(MAX_FINDINGS_ADDRESSED).default([]),
});

/** The validator report without the compile artefacts a client does not need. */
export interface ProposalValidation {
  readonly errors: Finding[];
  readonly warnings: Finding[];
  readonly stepCount: Record<string, number>;
  readonly blockLengths: Record<string, Record<string, number>>;
  readonly exportLength: number;
}

/**
 * A proposal, in one of three states:
 *
 * - `valid`: parsed, validated with no errors, round-tripped. Carries the
 *   revision, the report and the `!GSE3!` export.
 * - `invalid`: parsed and round-tripped but the validator reported errors.
 *   Carries the revision and the report (the UI shows it as failed with its
 *   rule ids, `.claude/rules/wizard.md`); no export string.
 * - `rejected`: did not parse as a sequence model, or could not be encoded.
 *   Carries only the reasons; no revision at all.
 *
 * `applied` is always `false`. The player accepts a proposal in the UI.
 */
export type Proposal =
  | {
      readonly status: "valid";
      readonly applied: false;
      readonly revision: Sequence;
      readonly encoded: string;
      readonly rationale: string;
      readonly findingsAddressed: string[];
      readonly validation: ProposalValidation;
      readonly parseFindings: SchemaFinding[];
    }
  | {
      readonly status: "invalid";
      readonly applied: false;
      readonly revision: Sequence;
      readonly rationale: string;
      readonly findingsAddressed: string[];
      readonly validation: ProposalValidation;
      readonly parseFindings: SchemaFinding[];
    }
  | {
      readonly status: "rejected";
      readonly applied: false;
      readonly reasons: string[];
      readonly rationale: string;
      readonly findingsAddressed: string[];
    };

export interface ProposalContext {
  /** The validator context for the player's level, spec and game version. */
  readonly validation: ValidationContext;
  /**
   * The original sequence's `MetaData.Author`, stripped before the prompt
   * (`sequenceForPrompt`) and restored here so the proposal keeps the
   * player's authorship. `undefined` leaves whatever the model sent.
   */
  readonly restoreAuthor?: string;
}

function trimReport(report: ValidationReport): ProposalValidation {
  return {
    errors: report.errors,
    warnings: report.warnings,
    stepCount: report.stepCount,
    blockLengths: report.blockLengths,
    exportLength: report.exportLength,
  };
}

/** Zod issues as `path: message` strings; values are never echoed. */
function issueReasons(error: z.ZodError): string[] {
  return error.issues.map(
    (issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`,
  );
}

/**
 * Turn a raw `propose_revision` argument into a {@link Proposal}. Never throws
 * on model-shaped input: every failure mode is a `rejected` proposal with
 * reasons the model can act on and the player can read.
 */
export function buildProposal(rawArgs: unknown, context: ProposalContext): Proposal {
  const args = ProposeRevisionArgsSchema.safeParse(rawArgs);
  if (!args.success) {
    return {
      status: "rejected",
      applied: false,
      reasons: issueReasons(args.error).map((reason) => `propose_revision argument ${reason}`),
      rationale: "",
      findingsAddressed: [],
    };
  }
  const { rationale, findingsAddressed } = args.data;

  let parsed: { value: Sequence; findings: SchemaFinding[] };
  try {
    parsed = parseWithFindings(SequenceSchema, args.data.revision);
  } catch (error) {
    const reasons =
      error instanceof z.ZodError
        ? issueReasons(error).map((reason) => `revision ${reason}`)
        : [`revision is not a sequence model (${error instanceof Error ? error.name : "error"})`];
    return { status: "rejected", applied: false, reasons, rationale, findingsAddressed };
  }

  const revision: Sequence =
    context.restoreAuthor === undefined
      ? parsed.value
      : { ...parsed.value, MetaData: { ...parsed.value.MetaData, Author: context.restoreAuthor } };

  let report: ValidationReport;
  let encoded: string;
  try {
    report = validate(revision, { ...context.validation, source: "ai" });
    encoded = encode("sequence", revision);
    const roundTrip = decode(encoded);
    if (roundTrip.kind !== "sequence") throw new Error("round trip did not decode as a sequence");
  } catch (error) {
    return {
      status: "rejected",
      applied: false,
      reasons: [
        `revision could not be validated or encoded (${error instanceof Error ? error.name : "error"})`,
      ],
      rationale,
      findingsAddressed,
    };
  }

  const validation = trimReport(report);
  if (report.errors.length > 0) {
    return {
      status: "invalid",
      applied: false,
      revision,
      rationale,
      findingsAddressed,
      validation,
      parseFindings: parsed.findings,
    };
  }
  return {
    status: "valid",
    applied: false,
    revision,
    encoded,
    rationale,
    findingsAddressed,
    validation,
    parseFindings: parsed.findings,
  };
}

/**
 * What the model is told after a `propose_revision` call: the outcome and the
 * rule ids, so it can fix an invalid proposal and try again. The export string
 * is not sent back — the model has no use for it.
 */
export function proposalToolResult(proposal: Proposal): { content: string; isError: boolean } {
  switch (proposal.status) {
    case "valid":
      return {
        content: JSON.stringify({
          status: "valid",
          message:
            "The proposal passed the validator. It is shown to the player as a proposal; it is not applied.",
          warnings: proposal.validation.warnings.map((finding) => finding.ruleId),
          stepCount: proposal.validation.stepCount,
        }),
        isError: false,
      };
    case "invalid":
      return {
        content: JSON.stringify({
          status: "invalid",
          message:
            "The proposal failed the validator. Fix the errors and call propose_revision again.",
          errors: proposal.validation.errors,
          warnings: proposal.validation.warnings.map((finding) => finding.ruleId),
        }),
        isError: true,
      };
    case "rejected":
      return {
        content: JSON.stringify({
          status: "rejected",
          message: "The proposal was not a sequence model and was discarded.",
          reasons: proposal.reasons,
        }),
        isError: true,
      };
  }
}
