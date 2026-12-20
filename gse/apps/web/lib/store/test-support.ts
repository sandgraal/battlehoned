/**
 * Test-only helpers for the local-store suites (M2-01). Not imported by any
 * page or route — only by `*.test.ts` under `lib/store/`.
 *
 * Bodies come from decoding the real (synthetic) fixture in `@gse/core`'s
 * corpus rather than being hand-built, so the store operates on the same model
 * shape the codec produces (AGENTS.md: tests use real fixtures).
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { decode } from "@gse/core";

import { createWorkspaceDatabase, type WorkspaceDatabase } from "./db";
import type { GseBody } from "./types";

const FIXTURE = path.resolve(
  import.meta.dirname,
  "../../../../packages/gse-core/fixtures/sequence_62_3307_12.1.0_synthetic.gse3",
);

/** The decoded sequence body from the corpus fixture. */
export function fixtureBody(): GseBody {
  const encoded = readFileSync(FIXTURE, "utf8").trim();
  return decode(encoded).value;
}

/**
 * A body with a different content hash from `fixtureBody()`, made by touching a
 * `MetaData` field. A structural clone keeps the original untouched.
 */
export function editedBody(note: string): GseBody {
  const body = structuredClone(fixtureBody()) as Record<string, unknown>;
  const metadata = (body["MetaData"] as Record<string, unknown> | undefined) ?? {};
  body["MetaData"] = { ...metadata, Author: `edited-${note}` };
  return body as GseBody;
}

let counter = 0;

/** A fresh, uniquely named database so suites never share IndexedDB state. */
export function freshDb(): WorkspaceDatabase {
  counter += 1;
  return createWorkspaceDatabase(`gse-test-${Date.now()}-${counter}`);
}
