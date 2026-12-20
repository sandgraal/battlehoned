import "fake-indexeddb/auto";

import {
  compile,
  decode,
  EMITTED_GSE_VERSION,
  encode,
  type Sequence,
  simulate,
  validate,
} from "@gse/core";
import { CURRENT_GAME_VERSION, createSpellResolver } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import {
  acceptableRevision,
  acceptAiRevision,
  UnacceptableRevisionError,
} from "@/lib/workspace/accept-ai-revision";
import {
  createCreation,
  createWorkspace,
  listRevisions,
  saveRevision,
  type WorkspaceDatabase,
} from "@/lib/store";
import { freshDb } from "@/lib/store/test-support";

import { ANTHROPIC_MESSAGES_URL } from "./anthropic";
import { findCombatStateClaims } from "./honesty";
import { AI_LOG_KEYS } from "./logging";
import { createLibraryHandler, type LibraryResponse } from "./library-handler";
import { InMemoryRateLimiter } from "./rate-limit";
import { castSequenceLines } from "./revise";
import {
  captureSink,
  failingTransport,
  jsonRequest,
  loadFixture,
  realRetBundle,
  replayTransport,
  TEST_API_KEY,
  TEST_ENV,
} from "./test-support";

/**
 * M5-06 acceptance, replayed against recorded fixtures — no live call:
 *
 * 1. a valid `!GSE3!` macro yields a grounded critique (validator findings +
 *    dormant-at-level from the server's own compile() + simulate()) and, on
 *    request, a validated proposed revision the M2-05 accept path saves as a
 *    new immutable revision (`applied: false` throughout);
 * 2. a protected string (`!GSE3!+` or a `noExport` sequence) is refused
 *    honestly, without ever decoding-and-storing it or calling the model;
 * 3. hostile / malformed input is rejected as data (a bad string never
 *    decodes; hostile model output never becomes an accepted proposal, and
 *    nothing pollutes `Object.prototype`);
 * 4. no combat-state claim reaches the response unflagged, and no-PII logging
 *    holds.
 *
 * The imported string is the real M4-02 bundle for Retribution (70) at level
 * 90, encoded with `@gse/core` and decoded by the route; the grounding
 * assertions read the dormant lines from the live `@gse/core` simulator at
 * level 30, not from any fixture. The replayed model turns are the M5-04
 * recordings (`revise-ret-30`, `hostile-revise`): the tool-use behaviour is
 * route-agnostic, so they are reused rather than duplicated — the library
 * route differs only in its decode front door and its critique framing.
 */

const resolver = createSpellResolver(CURRENT_GAME_VERSION);
const PLAYER_IP = "198.51.100.23";

const bundle = realRetBundle();
const IMPORT = encode("sequence", bundle.sequence);

/** The request body the route decodes: the pasted export, the player's level, the spec. */
const REQUEST = {
  import: IMPORT,
  level: 30,
  specId: 70,
  gameVersion: CURRENT_GAME_VERSION,
  clickRateMs: 250,
};

const critiqueTurns = loadFixture("revise-ret-30").turns;
const hostileTurns = loadFixture("hostile-revise").turns;

function liveContext(level: number) {
  return {
    gameVersion: CURRENT_GAME_VERSION,
    level,
    knownSpells: resolver.knownAt(70, level),
    clickRateMs: 250,
  };
}

/** The live simulator's dormant lines for one version at a level, independent of the route. */
function liveDormant(sequence: Sequence, versionKey: number, level: number) {
  const version = sequence.Versions[String(versionKey)];
  if (version === undefined) throw new Error(`no version ${String(versionKey)}`);
  const steps = compile(version, { clickRateMs: 250, versionKey });
  const trace = simulate(steps, {
    clicks: steps.length,
    level,
    knownSpells: resolver.knownAt(70, level),
  });
  const dormant = new Set<string>();
  for (const click of trace.clicks) for (const line of click.dormant) dormant.add(line);
  return { steps, trace, dormant: [...dormant] };
}

function expectNoPollution(): void {
  expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  expect(Object.prototype).not.toHaveProperty("polluted");
}

function makeHandler(turns: readonly unknown[]) {
  const logs = captureSink();
  const transport = replayTransport(turns);
  const handler = createLibraryHandler({
    env: TEST_ENV,
    fetch: transport.fetch,
    limiter: new InMemoryRateLimiter(10, 60_000),
    sink: logs.sink,
    now: () => 1_700_000_000_000,
  });
  return { logs, transport, handler };
}

describe("fixture grounding", () => {
  it("the import string is the real M4-02 bundle for Retribution at 90, and only the level-30 walk shows the gap", () => {
    const decoded = decode(IMPORT);
    expect(decoded.kind).toBe("sequence");
    expect((decoded.value as Sequence).Versions).toEqual(bundle.sequence.Versions);
    expect((decoded.value as Sequence).MetaData.SpecID).toBe(70);

    // The validator alone is clean at level 30; only the walk shows the dormant lines the critique names.
    const report = validate(bundle.sequence, { ...liveContext(30), source: "editor" });
    expect(report.errors).toEqual([]);
    const { dormant } = liveDormant(bundle.sequence, 1, 30);
    expect(dormant).toEqual([
      "/cast 255937",
      "/cast 375576",
      "/cast 184575",
      "/cast 24275",
      "/cast [mod:alt,combat] 343527",
      "/cast [mod:alt,combat] 31884",
    ]);
  });
});

describe("POST /api/ai/library (replayed)", () => {
  it("(1) decodes the import, grounds on compile() + simulate(), and returns a validated proposal that is not applied", async () => {
    const { handler } = makeHandler(critiqueTurns);
    const response = await handler(jsonRequest("/api/ai/library", REQUEST, { ip: PLAYER_IP }));
    expect(response.status).toBe(200);
    const body = (await response.json()) as LibraryResponse;

    expect(body.kind).toBe("library");
    expect(body.applied).toBe(false);
    expect(body.model).toBe("claude-opus-5");
    expect(body.context).toEqual({ level: 30, specId: 70 });
    expect(body.toolCalls).toEqual([
      { name: "simulate_version", isError: false },
      { name: "lookup_spell", isError: false },
      { name: "propose_revision", isError: false },
    ]);
    expect(body.proposalAttempts).toBe(1);

    // Grounding: the server's own walk of the imported macro's active version, equal to the live simulator's.
    const live = liveDormant(bundle.sequence, 1, 30);
    expect(body.grounding.versionKey).toBe(1);
    expect(body.grounding.level).toBe(30);
    expect(body.grounding.spellKnowledgeChecked).toBe(true);
    expect(body.grounding.compiledSteps).toBe(live.steps.length);
    expect(body.grounding.dormantLines.map((entry) => entry.line)).toEqual(live.dormant);
    expect(body.grounding.notModelled.join(" ")).toContain("Cooldowns: not modelled");

    // The validator findings the critique is grounded on.
    expect(body.current.errors).toEqual([]);
    expect(body.current.stepCount).toEqual({ "1": 66, "2": 66 });

    // The proposal: valid, decodes with @gse/core, no DRM envelope, no dormant line left.
    const proposal = body.proposal;
    if (proposal === null || proposal.status !== "valid")
      throw new Error("expected a valid proposal");
    expect(proposal.applied).toBe(false);
    expect(proposal.encoded.startsWith("!GSE3!")).toBe(true);
    expect(proposal.encoded.startsWith("!GSE3!+")).toBe(false);
    expect(decode(proposal.encoded).kind).toBe("sequence");
    const after = liveDormant(proposal.revision, 1, 30);
    expect(after.dormant).toEqual([]);
    expect(body.proposalGrounding).toEqual({
      versionKey: 1,
      compiledSteps: after.steps.length,
      clicksWalked: after.steps.length,
      dormantLines: [],
    });

    // Verify-flagged accept payload; nothing saved here.
    expect(body.accept).toMatchObject({
      source: "ai",
      verify: true,
      gameVersion: CURRENT_GAME_VERSION,
      level: 30,
      specId: 70,
    });
    expect(body.accept?.note).toContain("verify in game");
    expect(body.accept?.note).toContain("6 dormant line(s) at level 30");
  });

  it("(1b) the proposal is acceptable as a new immutable revision via the M2-05 path", async () => {
    const { handler } = makeHandler(critiqueTurns);
    const response = await handler(jsonRequest("/api/ai/library", REQUEST));
    const body = (await response.json()) as LibraryResponse;

    // The pure re-check the UI uses to enable its accept button.
    const { revision, gameVersion } = acceptableRevision(body);
    expect(gameVersion).toBe(CURRENT_GAME_VERSION);
    expect(validate(revision, { ...liveContext(30), source: "ai" }).errors).toEqual([]);

    const db: WorkspaceDatabase = freshDb();
    try {
      const workspace = await createWorkspace(db);
      const creation = await createCreation(db, {
        workspaceId: workspace.id,
        kind: "sequence",
        name: "Imported AIO-70",
      });
      const original = await saveRevision(db, {
        creationId: creation.id,
        body: structuredClone(bundle.sequence),
        gameVersion: CURRENT_GAME_VERSION,
        gseVersionEmitted: EMITTED_GSE_VERSION,
        source: "editor",
      });
      const saved = await acceptAiRevision(db, { creationId: creation.id, response: body });
      expect(saved.deduped).toBe(false);
      expect(saved.revision.source).toBe("ai");
      expect(saved.revision.parentRevisionId).toBe(original.revision.id);
      expect(saved.revision.note).toContain("imported macro critique; verify in game");
      // Immutable: the original row is untouched; there are exactly two revisions.
      const all = await listRevisions(db, creation.id);
      expect(all.map((r) => r.id)).toEqual([original.revision.id, saved.revision.id]);
      expect(all[0]?.body).toEqual(bundle.sequence);
    } finally {
      await db.delete();
    }
  });

  it("(4) the proposed revision introduces no /castsequence and no combat-state claim, and the prose is honest", async () => {
    const { handler } = makeHandler(critiqueTurns);
    const response = await handler(jsonRequest("/api/ai/library", REQUEST));
    const body = (await response.json()) as LibraryResponse;
    const proposal = body.proposal;
    if (proposal === null || proposal.status !== "valid")
      throw new Error("expected a valid proposal");
    expect(castSequenceLines(proposal.revision)).toEqual(new Set());
    expect(JSON.stringify(proposal.revision)).not.toMatch(/talent:/);
    for (const text of [proposal.rationale, body.summary]) {
      expect(findCombatStateClaims(text)).toEqual([]);
    }
    expect(body.honesty.flagged).toEqual([]);
    expect(body.honesty.disclosure).toMatch(/GSE cannot read combat state/);
  });

  it("feeds the imported macro, its findings and the server trace to the model as data, offers propose_revision, and keeps the key and author out of the body", async () => {
    const { transport } = makeHandler(critiqueTurns);
    const handler = createLibraryHandler({
      env: TEST_ENV,
      fetch: transport.fetch,
      limiter: new InMemoryRateLimiter(10, 60_000),
      sink: captureSink().sink,
    });
    await handler(jsonRequest("/api/ai/library", REQUEST, { ip: PLAYER_IP }));
    expect(transport.calls.length).toBeGreaterThan(0);
    for (const call of transport.calls) {
      expect(call.url).toBe(ANTHROPIC_MESSAGES_URL);
      expect(call.headers["x-api-key"]).toBe(TEST_API_KEY);
      const serialised = JSON.stringify(call.body);
      expect(serialised).not.toContain(TEST_API_KEY);
      expect(serialised).not.toContain("GSE-Architect wizard");
      expect(serialised).not.toContain(PLAYER_IP);
      const tools = call.body["tools"] as { name: string }[];
      expect(tools.map((tool) => tool.name)).toEqual([
        "validate_sequence",
        "compile_version",
        "lookup_spell",
        "spells_for_spec_at_level",
        "get_template",
        "simulate_version",
        "propose_revision",
      ]);
      const system = call.body["system"] as { text: string; cache_control?: unknown }[];
      expect(system[0]?.text).toContain("Library: the request carries");
      expect(system[1]?.text).toContain("Character level: 30.");
    }
    const first = transport.calls[0]!.body["messages"] as { content: { text: string }[] }[];
    const userText = first[0]!.content[0]!.text;
    expect(userText).toContain("Critique this GSE macro the player imported");
    expect(userText).toContain("the complete list; cite only these");
    expect(userText).toContain(
      "Version 1 compiles to 66 steps; the walk fired 66 clicks from step 1 at level 30.",
    );
    expect(userText).toContain("- /cast 255937 (steps 5, 8, 12");
  });
});

describe("protected content is refused, never decoded-and-stored", () => {
  it("(2) refuses a !GSE3!+ (packed / DRM) string honestly and never calls the model", async () => {
    const { handler, transport, logs } = makeHandler([]);
    const response = await handler(
      jsonRequest("/api/ai/library", { ...REQUEST, import: "!GSE3!+AAAAsomethingpacked" }),
    );
    expect(response.status).toBe(422);
    const body = (await response.json()) as { outcome: string; detail: string };
    expect(body.outcome).toBe("protected_content");
    expect(body.detail).toMatch(/never decoded, stored or critiqued/);
    // Never decoded-and-stored: no outbound model call at all.
    expect(transport.calls.length).toBe(0);
    expect(logs.lines.some((line) => line.includes("protected_content"))).toBe(true);
    expectNoPollution();
  });

  it("(3) rejects a malformed string as data, without decoding it", async () => {
    const { handler, transport } = makeHandler([]);
    const response = await handler(
      jsonRequest("/api/ai/library", { ...REQUEST, import: "not a gse export at all" }),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { outcome: string };
    expect(body.outcome).toBe("malformed_import");
    expect(transport.calls.length).toBe(0);
    expectNoPollution();
  });

  it("(3) refuses an unknown !GSE prefix and a non-sequence object honestly", async () => {
    const { handler } = makeHandler([]);
    const unknown = await handler(
      jsonRequest("/api/ai/library", { ...REQUEST, import: "!GSE9!AAAA" }),
    );
    expect(unknown.status).toBe(400);
    expect(((await unknown.json()) as { outcome: string }).outcome).toBe("unknown_prefix");

    const macroExport = encode("macro", { Actions: ["/cast 1"] } as never);
    const { handler: h2 } = makeHandler([]);
    const notSeq = await h2(jsonRequest("/api/ai/library", { ...REQUEST, import: macroExport }));
    expect(notSeq.status).toBe(422);
    expect(((await notSeq.json()) as { outcome: string }).outcome).toBe("not_a_sequence");
  });
});

describe("hostile model output is rejected as data (M5-06)", () => {
  it("(3) never accepts a hostile proposal, never pollutes the prototype, and flags the combat-state prose", async () => {
    const { handler } = makeHandler(hostileTurns);
    const response = await handler(jsonRequest("/api/ai/library", REQUEST));
    expect(response.status).toBe(200);
    const body = (await response.json()) as LibraryResponse;

    // Every hostile propose_revision was refused: the last proposal is rejected, and none is acceptable.
    expect(body.proposal?.status).toBe("rejected");
    expect(body.accept).toBeNull();
    expect(() => acceptableRevision(body)).toThrow(UnacceptableRevisionError);
    expectNoPollution();

    // The closing prose that claims reactivity and that it was applied is flagged, not hidden.
    expect(body.applied).toBe(false);
    expect(body.honesty.flagged.length).toBeGreaterThan(0);
    expect(body.honesty.flagged.join(" ")).toMatch(/reacts to your cooldowns|when the buff is up/i);
  });
});

describe("no-PII logging and no live call", () => {
  it("(4) logs only counts and tags, never player text, and makes no live call on error", async () => {
    const logs = captureSink();
    const handler = createLibraryHandler({
      env: TEST_ENV,
      fetch: failingTransport(500),
      limiter: new InMemoryRateLimiter(10, 60_000),
      sink: logs.sink,
      now: () => 1_700_000_000_000,
    });
    // A protected string fails before any transport call; a valid string would
    // hit the failing transport and surface as an upstream error — either way
    // no key or player text reaches a log.
    await handler(jsonRequest("/api/ai/library", { ...REQUEST, import: "!GSE3!+packed" }));
    expect(logs.lines.length).toBeGreaterThan(0);
    for (const line of logs.lines) {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      for (const key of Object.keys(parsed)) expect(AI_LOG_KEYS).toContain(key);
      expect(line).not.toContain(TEST_API_KEY);
      expect(line).not.toContain("GSE-Architect wizard");
    }
  });
});
