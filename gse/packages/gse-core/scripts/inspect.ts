/**
 * `scripts/inspect.ts <file>` — the summary `/fixture` reads before a GSE
 * export string enters the corpus (M1-08; `.claude/skills/fixture/SKILL.md`
 * step 2).
 *
 *     pnpm --filter @gse/core exec tsx scripts/inspect.ts <file>
 *
 * Decodes the file with `@gse/core` (`decode`, so every rule of
 * `docs/GSE_FORMAT.md` §9 applies) and prints one `key: value` line per item:
 *
 *     kind            sequence | collection | variable | macro
 *     name            the sequence / variable / macro name (not for a collection)
 *     gse_version     MetaData.GSEVersion (sequence only)
 *     spec            MetaData.SpecID (sequence only)
 *     element_count   the wire's ElementCount (collection only)
 *     members         Sequences=n Variables=n Macros=n (collection only)
 *     block_types     every block Type used, at any depth, comma-separated
 *     step_functions  every StepFunction used (version or Loop / If), comma-separated
 *     findings        decode-time findings (rule id at path), or none
 *
 * For a collection the block types and step functions are the union over its
 * Sequence members; there is no single GSE version or spec, so those lines
 * are omitted. Exit 1 with the reason on stderr for anything the codec
 * refuses: a `!GSE3!+` string is reported as protected content, an unknown
 * `!GSE…!` prefix by name. Nothing here reaches the network.
 */
import { readFileSync } from "node:fs";

import {
  type Collection,
  decode,
  type DecodedGseObject,
  type GseBlock,
  ProtectedContentError,
  type Sequence,
  UnknownPrefixError,
} from "../src/index";

const INTEGER_KEY = /^(0|[1-9][0-9]*)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

interface Summary {
  blockTypes: Set<string>;
  stepFunctions: Set<string>;
}

/** Every block at any depth: Loop children (integer keys) and both If branches. */
function walkBlocks(blocks: readonly unknown[], summary: Summary): void {
  for (const block of blocks) {
    if (!isRecord(block)) continue;
    const type = block["Type"];
    if (typeof type === "string") summary.blockTypes.add(type);
    if (typeof block["StepFunction"] === "string") {
      summary.stepFunctions.add(block["StepFunction"]);
    }
    if (type === "If") {
      for (const branch of ["1", "2"]) {
        const items = block[branch];
        if (Array.isArray(items)) walkBlocks(items as GseBlock[], summary);
      }
    } else if (type === "Loop") {
      const children = Object.keys(block)
        .filter((key) => INTEGER_KEY.test(key))
        .map((key) => block[key]);
      walkBlocks(children, summary);
    }
  }
}

function summariseSequence(sequence: Sequence, summary: Summary): void {
  const versions: unknown = sequence.Versions;
  if (!isRecord(versions)) return;
  for (const key of Object.keys(versions)) {
    const version = versions[key];
    if (!isRecord(version)) continue;
    if (typeof version["StepFunction"] === "string") {
      summary.stepFunctions.add(version["StepFunction"]);
    }
    if (Array.isArray(version["Actions"])) walkBlocks(version["Actions"], summary);
  }
}

function list(values: Set<string>): string {
  return [...values].sort().join(", ");
}

function lines(decoded: DecodedGseObject): string[] {
  const out: string[] = [`kind: ${decoded.kind}`];
  const summary: Summary = { blockTypes: new Set(), stepFunctions: new Set() };

  switch (decoded.kind) {
    case "sequence": {
      const sequence = decoded.value as Sequence;
      const meta = sequence.MetaData;
      out.push(`name: ${meta.Name ?? ""}`);
      out.push(`gse_version: ${meta.GSEVersion ?? ""}`);
      out.push(`spec: ${meta.SpecID ?? ""}`);
      summariseSequence(sequence, summary);
      break;
    }
    case "collection": {
      const collection = decoded.value as Collection;
      const sequences = collection.Sequences ?? {};
      const variables = collection.Variables ?? {};
      const macros = collection.Macros ?? {};
      out.push(`element_count: ${collection.ElementCount ?? ""}`);
      out.push(
        `members: Sequences=${Object.keys(sequences).length} Variables=${Object.keys(variables).length} Macros=${Object.keys(macros).length}`,
      );
      for (const name of Object.keys(sequences)) {
        const member = sequences[name];
        if (member !== undefined) summariseSequence(member, summary);
      }
      break;
    }
    case "variable":
    case "macro": {
      const record = decoded.value as { name?: string };
      out.push(`name: ${record.name ?? ""}`);
      break;
    }
  }

  out.push(`block_types: ${list(summary.blockTypes)}`);
  out.push(`step_functions: ${list(summary.stepFunctions)}`);
  const findings = decoded.findings.map((finding) =>
    finding.path === undefined ? finding.ruleId : `${finding.ruleId} at ${finding.path}`,
  );
  out.push(`findings: ${findings.length === 0 ? "none" : findings.join(", ")}`);
  return out;
}

function main(argv: readonly string[]): number {
  const file = argv[0];
  if (file === undefined || argv.length !== 1) {
    process.stderr.write("usage: tsx scripts/inspect.ts <export-file>\n");
    return 2;
  }
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    process.stderr.write(`cannot read ${file}: ${(error as Error).message}\n`);
    return 2;
  }
  try {
    process.stdout.write(`${lines(decode(text)).join("\n")}\n`);
    return 0;
  } catch (error) {
    if (error instanceof ProtectedContentError) {
      process.stderr.write(`refused: protected content — ${error.message}\n`);
    } else if (error instanceof UnknownPrefixError) {
      process.stderr.write(`refused: unknown prefix ${error.prefix} — ${error.message}\n`);
    } else if (error instanceof Error) {
      process.stderr.write(`refused: ${error.name}: ${error.message}\n`);
    } else {
      process.stderr.write(`refused: ${String(error)}\n`);
    }
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
