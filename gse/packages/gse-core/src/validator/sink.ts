/**
 * Where findings go. The sink splits them by severity, gives each rule id
 * the severity the catalogue assigns it, and reports each
 * (rule id, versionKey, blockPath or path) once — whether the compiler
 * raised it or the validator derived it (`docs/MACRO_CONVENTIONS.md` §4).
 * The first finding for a location wins, so the compiler's, with its click
 * math, is pushed before the validator's own.
 */
import { RULE_CATALOGUE } from "./catalogue";
import type { Finding, FindingSeverity } from "./index";

const SEVERITY_OF: ReadonlyMap<string, FindingSeverity> = new Map(
  RULE_CATALOGUE.map((rule) => [rule.id, rule.severity]),
);

/** The location fields a finding carries. */
export interface Where {
  blockPath?: string;
  versionKey?: number;
  path?: string;
}

/** `emit(ruleId, where, message, fix?)` builds a finding; `raw(finding)` forwards one as it is. */
export interface Emitter {
  emit: (ruleId: string, where: Where, message: string, fix?: string) => void;
  raw: (finding: Finding) => void;
}

export type Emit = Emitter["emit"];

function build(ruleId: string, where: Where, message: string, fix?: string): Finding {
  const severity = SEVERITY_OF.get(ruleId);
  if (severity === undefined) {
    throw new Error(`validator: ${ruleId} is not in the docs/MACRO_CONVENTIONS.md §4 catalogue`);
  }
  const finding: Finding = { ruleId, severity, message };
  if (where.blockPath !== undefined) finding.blockPath = where.blockPath;
  if (where.versionKey !== undefined) finding.versionKey = where.versionKey;
  if (where.path !== undefined) finding.path = where.path;
  if (fix !== undefined) finding.fix = fix;
  return finding;
}

const locationKey = (finding: Finding): string =>
  [finding.ruleId, finding.versionKey ?? "", finding.blockPath ?? "", finding.path ?? ""].join(
    "\0",
  );

export class Sink implements Emitter {
  readonly errors: Finding[] = [];
  readonly warnings: Finding[] = [];
  private readonly seen = new Set<string>();

  readonly raw = (finding: Finding): void => {
    const key = locationKey(finding);
    if (this.seen.has(key)) return;
    this.seen.add(key);
    (finding.severity === "error" ? this.errors : this.warnings).push(finding);
  };

  readonly emit: Emit = (ruleId, where, message, fix) => {
    this.raw(build(ruleId, where, message, fix));
  };

  /**
   * An emitter whose findings name a Collection member: `path` becomes
   * `<prefix>` or `<prefix>.<path>`; `blockPath` and `versionKey` stay inside
   * the member.
   */
  scoped(prefix: string): Emitter {
    const raw = (finding: Finding): void => {
      const path = finding.path === undefined ? prefix : `${prefix}.${finding.path}`;
      this.raw({ ...finding, path });
    };
    return {
      raw,
      emit: (ruleId, where, message, fix) => raw(build(ruleId, where, message, fix)),
    };
  }
}
