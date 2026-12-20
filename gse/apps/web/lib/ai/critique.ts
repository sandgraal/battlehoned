import { type Finding, ruleCatalogue } from "@gse/core";
import { z } from "zod";

import type { ToolDefinition } from "./anthropic";
import type { ProposalValidation } from "./proposal";

/**
 * The critique gate (M5-03): the model explains the validator's findings, and
 * this module makes sure it explains *those* findings and nothing else.
 *
 * The factual basis of a critique is the `@gse/core` validator report for the
 * sequence the player sent — not the model's memory of the rule catalogue.
 * The route lists every finding for the model (rule id, severity, location,
 * the catalogue's message and fix), and the model answers through the
 * `report_critique` tool with one explanation per finding. Its argument is
 * untrusted input: {@link buildCritique} parses it with Zod, then matches each
 * item against the real findings by rule id and location. An item that names
 * a rule the validator did not raise for this sequence — or a rule that is not
 * in the catalogue at all — is dropped and reported to the model as
 * unsupported, never shown to the player as a finding.
 *
 * The response's `findings` array is therefore always exactly the validator's
 * findings, in report order, each carrying the model's explanation where one
 * grounded. A critique is advisory: it proposes nothing to apply, and the
 * route that hosts it offers no `propose_revision` tool.
 */

export const MAX_CRITIQUE_ITEMS = 60;
export const MAX_CRITIQUE_TEXT_CHARS = 1500;
export const MAX_CRITIQUE_SUMMARY_CHARS = 4000;
const MAX_RULE_ID_CHARS = 64;
const MAX_LOCATION_CHARS = 200;

/** One item of a `report_critique` call: which finding, why it matters, how to fix it. */
const CritiqueItemSchema = z.object({
  ruleId: z.string().max(MAX_RULE_ID_CHARS),
  versionKey: z.number().int().nonnegative().optional(),
  blockPath: z.string().max(MAX_LOCATION_CHARS).optional(),
  path: z.string().max(MAX_LOCATION_CHARS).optional(),
  why: z.string().max(MAX_CRITIQUE_TEXT_CHARS),
  fix: z.string().max(MAX_CRITIQUE_TEXT_CHARS),
});

/** The `report_critique` tool's arguments, as the model must supply them. */
export const ReportCritiqueArgsSchema = z.object({
  summary: z.string().max(MAX_CRITIQUE_SUMMARY_CHARS).default(""),
  findings: z.array(CritiqueItemSchema).max(MAX_CRITIQUE_ITEMS).default([]),
});
type CritiqueItem = z.infer<typeof CritiqueItemSchema>;

export const REPORT_CRITIQUE_TOOL: ToolDefinition = {
  name: "report_critique",
  description:
    "Submit the critique: one entry per validator finding listed in the request, each with the finding's rule id (and its versionKey, blockPath or path when the request shows one), why it matters to the player, and how to fix it. The app matches every entry against the validator's own findings; an entry naming a rule the validator did not raise for this sequence is dropped and reported back. Nothing is changed by this call — a critique is advice, not a proposal.",
  input_schema: {
    type: "object",
    properties: {
      summary: {
        type: "string",
        description: "Two or three sentences for the player on the overall state of the sequence.",
      },
      findings: {
        type: "array",
        items: {
          type: "object",
          properties: {
            ruleId: { type: "string", description: "A rule id from the request's finding list." },
            versionKey: { type: "integer" },
            blockPath: { type: "string" },
            path: { type: "string" },
            why: { type: "string", description: "Why this finding matters, for the player." },
            fix: { type: "string", description: "How to fix it, concretely." },
          },
          required: ["ruleId", "why", "fix"],
        },
      },
    },
    required: ["summary", "findings"],
  },
};

/** The model's explanation of one validator finding. Untrusted text, shown as text. */
export interface CritiqueExplanation {
  readonly why: string;
  readonly fix: string;
}

/** One validator finding, verbatim, with the model's explanation when it grounded one. */
export interface CritiqueFinding {
  readonly finding: Finding;
  readonly explanation: CritiqueExplanation | null;
}

/** Why a `report_critique` entry was dropped. */
export type UnsupportedReason =
  "not_in_catalogue" | "not_raised_for_this_sequence" | "location_does_not_match";

/**
 * An entry the model submitted that no validator finding supports. `ruleId`
 * is the catalogue id when the model named a real rule, and `null` when it
 * named something outside the catalogue — the model's string is never echoed
 * to the player.
 */
export interface UnsupportedItem {
  readonly ruleId: string | null;
  readonly reason: UnsupportedReason;
}

/**
 * A critique, in one of three states:
 *
 * - `grounded`: every entry matched a validator finding and every finding has
 *   an explanation.
 * - `partial`: parsed, but some entries were unsupported (dropped) or some
 *   findings are still unexplained. `findings` is complete either way.
 * - `rejected`: the argument was not a critique at all. Carries the reasons
 *   and the findings with no explanations.
 */
export interface Critique {
  readonly status: "grounded" | "partial" | "rejected";
  /** Always `false`: a critique proposes nothing to apply. */
  readonly applied: false;
  /** The model's summary of the sequence. Untrusted text, shown as text. */
  readonly summary: string;
  /** Exactly the validator's findings, errors then warnings, in report order. */
  readonly findings: CritiqueFinding[];
  readonly unsupported: UnsupportedItem[];
  /** Zod issues when `status` is `rejected`; values are never echoed. */
  readonly reasons: string[];
}

export interface CritiqueContext {
  /** The validator's report for the player's sequence: the only source of findings. */
  readonly report: ProposalValidation;
}

/** The validator's findings in report order: errors first, then warnings. */
export function reportFindings(report: ProposalValidation): Finding[] {
  return [...report.errors, ...report.warnings];
}

/** A critique with no explanations: what the player gets when the model made no grounded call. */
export function emptyCritique(report: ProposalValidation): Critique {
  return {
    status: "partial",
    applied: false,
    summary: "",
    findings: reportFindings(report).map((finding) => ({ finding, explanation: null })),
    unsupported: [],
    reasons: [],
  };
}

const CATALOGUE_IDS: ReadonlySet<string> = new Set(ruleCatalogue().map((rule) => rule.id));

/** Zod issues as `path: message`; the offending values are never echoed. */
function issueReasons(error: z.ZodError): string[] {
  return error.issues
    .slice(0, 20)
    .map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`);
}

/** Whether the location the model gave (if any) agrees with the finding's. */
function locationMatches(item: CritiqueItem, finding: Finding): boolean {
  if (item.versionKey !== undefined && item.versionKey !== finding.versionKey) return false;
  if (item.blockPath !== undefined && item.blockPath !== finding.blockPath) return false;
  if (item.path !== undefined && item.path !== finding.path) return false;
  return true;
}

/**
 * Turn a raw `report_critique` argument into a {@link Critique}. Never throws
 * on model-shaped input; every failure is data. Entries are matched to
 * findings by rule id and, when the entry gives one, by location; an entry
 * without a location explains every finding of that rule.
 */
export function buildCritique(rawArgs: unknown, context: CritiqueContext): Critique {
  const findings = reportFindings(context.report);
  const args = ReportCritiqueArgsSchema.safeParse(rawArgs);
  if (!args.success) {
    return {
      status: "rejected",
      applied: false,
      summary: "",
      findings: findings.map((finding) => ({ finding, explanation: null })),
      unsupported: [],
      reasons: issueReasons(args.error).map((reason) => `report_critique argument ${reason}`),
    };
  }

  // Explanations keyed by the finding's index in the report; a later entry for
  // the same finding replaces an earlier one. A `Map`, not an array or object
  // written by bracket, so nothing model-supplied ever becomes a property key.
  const explanations = new Map<number, CritiqueExplanation>();
  const unsupported: UnsupportedItem[] = [];
  for (const item of args.data.findings) {
    if (!CATALOGUE_IDS.has(item.ruleId)) {
      unsupported.push({ ruleId: null, reason: "not_in_catalogue" });
      continue;
    }
    let sameRule = false;
    let matched = false;
    findings.forEach((finding, index) => {
      if (finding.ruleId !== item.ruleId) return;
      sameRule = true;
      if (!locationMatches(item, finding)) return;
      matched = true;
      explanations.set(index, { why: item.why, fix: item.fix });
    });
    if (!matched) {
      unsupported.push({
        ruleId: item.ruleId,
        reason: sameRule ? "location_does_not_match" : "not_raised_for_this_sequence",
      });
    }
  }

  const complete = explanations.size === findings.length;
  return {
    status: complete && unsupported.length === 0 ? "grounded" : "partial",
    applied: false,
    summary: args.data.summary,
    findings: findings.map((finding, index) => ({
      finding,
      explanation: explanations.get(index) ?? null,
    })),
    unsupported,
    reasons: [],
  };
}

/** The location of a finding, for telling the model which ones it has not explained. */
function locationOf(finding: Finding): Record<string, unknown> {
  return {
    ruleId: finding.ruleId,
    ...(finding.versionKey === undefined ? {} : { versionKey: finding.versionKey }),
    ...(finding.blockPath === undefined ? {} : { blockPath: finding.blockPath }),
    ...(finding.path === undefined ? {} : { path: finding.path }),
  };
}

/**
 * What the model is told after a `report_critique` call. An unsupported entry
 * is an error so the model resubmits without it; findings it has not yet
 * explained are listed so it can complete the critique.
 */
export function critiqueToolResult(critique: Critique): { content: string; isError: boolean } {
  if (critique.status === "rejected") {
    return {
      content: JSON.stringify({
        status: "rejected",
        message: "The critique was not in the expected shape and was discarded.",
        reasons: critique.reasons,
      }),
      isError: true,
    };
  }
  const unexplained = critique.findings
    .filter((entry) => entry.explanation === null)
    .map((entry) => locationOf(entry.finding));
  if (critique.unsupported.length > 0) {
    return {
      content: JSON.stringify({
        status: "unsupported_entries",
        message:
          "Some entries name a rule the validator did not raise for this sequence (or a rule that is not in the catalogue). They were dropped. Resubmit with only the findings listed in the request.",
        unsupported: critique.unsupported,
        unexplained,
      }),
      isError: true,
    };
  }
  return {
    content: JSON.stringify({
      status: critique.status,
      message:
        critique.status === "grounded"
          ? "Every finding is explained. The critique is shown to the player as advice; nothing is applied."
          : "Recorded. Some validator findings still have no explanation; resubmit with all of them to complete the critique.",
      unexplained,
    }),
    isError: false,
  };
}

/** Every piece of model text in a critique, for the honesty lint. */
export function critiqueText(critique: Critique): string {
  const parts = [critique.summary];
  for (const entry of critique.findings) {
    if (entry.explanation !== null) parts.push(entry.explanation.why, entry.explanation.fix);
  }
  return parts.join("\n\n");
}

/**
 * The findings as the model is shown them: numbered, with the catalogue's
 * own message and fix text, so the model cites what the validator said rather
 * than what it remembers. Rule ids and text here come from `@gse/core`.
 */
export function findingsForPrompt(report: ProposalValidation): string {
  const findings = reportFindings(report);
  if (findings.length === 0) {
    return "(none — the validator raised no errors and no warnings for this sequence)";
  }
  return findings
    .map((finding, index) => {
      const where = [
        finding.versionKey === undefined ? null : `versionKey ${finding.versionKey}`,
        finding.blockPath === undefined ? null : `blockPath "${finding.blockPath}"`,
        finding.path === undefined ? null : `path "${finding.path}"`,
      ]
        .filter((part) => part !== null)
        .join(", ");
      const lines = [
        `${index + 1}. ${finding.ruleId} (${finding.severity})${where === "" ? "" : ` at ${where}`}`,
        `   validator: ${finding.message}`,
      ];
      if (finding.fix !== undefined) lines.push(`   validator fix: ${finding.fix}`);
      return lines.join("\n");
    })
    .join("\n");
}
