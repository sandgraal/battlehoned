import { decode, type Sequence, validate } from "@gse/core";
import { generateBundle, getTemplate } from "@gse/rotations";
import { CURRENT_GAME_VERSION, createSpellResolver } from "@gse/wow-data";
import { beforeEach, describe, expect, it } from "vitest";

import { ANTHROPIC_MESSAGES_URL } from "./anthropic";
import { reportFindings } from "./critique";
import {
  createAiHandler,
  type CritiqueResponse,
  type ExplainResponse,
  MAX_ROUNDS,
  type RefineResponse,
} from "./handler";
import { findCombatStateClaims } from "./honesty";
import { AI_LOG_KEYS } from "./logging";
import { InMemoryRateLimiter } from "./rate-limit";
import {
  captureSink,
  failingTransport,
  flawedRetSequence,
  jsonRequest,
  loadFixture,
  replayTransport,
  TEST_API_KEY,
  TEST_ENV,
} from "./test-support";

/**
 * M5-02 acceptance, replayed against recorded fixtures — no live call:
 *
 * 1. explain returns grounded, honest output for a real bundle;
 * 2. refine proposes a change validated by `@gse/core`, returned as a
 *    proposal and not applied;
 * 3. hostile / malformed model output is rejected as data;
 * 4. no-PII logging holds.
 *
 * The "real bundle" is the M4-02 generator's output for Retribution (70) at
 * level 90; the first test proves the fixture still equals it.
 */

const resolver = createSpellResolver(CURRENT_GAME_VERSION);
const HABITS = { cooldowns: true, aoe: false, pet: true, autoTarget: false };
const PLAYER_IP = "198.51.100.23";
/** Player text with a character name and a realm — must never reach a log. */
const PII_QUESTION = "Why is Templar's Verdict first? My character is Thrallbane on Area-52.";

function realBundle() {
  const template = getTemplate(70);
  if (template === undefined) throw new Error("no Retribution template");
  const bundle = generateBundle({ template, level: 90, habits: HABITS, resolver });
  if (bundle === null) throw new Error("no bundle at level 90");
  return bundle;
}

const explainFixture = loadFixture("explain-ret-90");
const refineFixture = loadFixture("refine-ret-90");
const hostileFixture = loadFixture("hostile-refine");
const critiqueFixture = loadFixture("critique-flawed-ret-90");
const hostileCritiqueFixture = loadFixture("hostile-critique");

/** The live validator's findings for the critique fixtures' sequence, computed independently of the route. */
function liveCritiqueFindings() {
  return reportFindings(
    validate(flawedRetSequence(), {
      gameVersion: CURRENT_GAME_VERSION,
      level: 90,
      knownSpells: resolver.knownAt(70, 90),
      source: "editor",
    }),
  );
}

/** Assert Object.prototype was not touched by a hostile payload. */
function expectNoPollution(): void {
  expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  expect(Object.prototype).not.toHaveProperty("polluted");
}

describe("fixture grounding", () => {
  it("the recorded request sequence is the real M4-02 bundle for Retribution at 90", () => {
    const bundle = realBundle();
    expect(explainFixture.request["sequence"]).toEqual(bundle.sequence);
    expect(refineFixture.request["sequence"]).toEqual(bundle.sequence);
    expect(explainFixture.request["guide"]).toEqual(bundle.guide);
    expect(explainFixture.provenance.kind).toBe("synthetic");
    expect(bundle.report.errors).toEqual([]);
  });

  it("the critique fixtures' sequence is that bundle with the five deliberate flaws, and trips known rules", () => {
    const flawed = flawedRetSequence();
    expect(critiqueFixture.request["sequence"]).toEqual(flawed);
    expect(hostileCritiqueFixture.request["sequence"]).toEqual(flawed);
    expect(critiqueFixture.provenance.kind).toBe("synthetic");
    expect(liveCritiqueFindings().map((finding) => finding.ruleId)).toEqual([
      "E_UNKNOWN_COMMAND",
      "E_TALENT_COND",
      "W_KEYPRESS_LEGACY",
      "W_SPELL_NAME",
      "W_TARGETENEMY",
    ]);
  });
});

describe("POST /api/ai/critique (replayed)", () => {
  let logs: ReturnType<typeof captureSink>;
  let transport: ReturnType<typeof replayTransport>;
  let handler: ReturnType<typeof createAiHandler>;

  beforeEach(() => {
    logs = captureSink();
    transport = replayTransport(critiqueFixture.turns);
    handler = createAiHandler("critique", {
      env: TEST_ENV,
      fetch: transport.fetch,
      limiter: new InMemoryRateLimiter(10, 60_000),
      sink: logs.sink,
      now: () => 1_700_000_000_000,
    });
  });

  it("(1) is grounded: reports exactly the validator's findings and drops the two the validator did not raise", async () => {
    const response = await handler(
      jsonRequest(
        "/api/ai/critique",
        { ...critiqueFixture.request, question: PII_QUESTION },
        { ip: PLAYER_IP },
      ),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as CritiqueResponse;

    expect(body.kind).toBe("critique");
    expect(body.applied).toBe(false);
    expect(body.critique.applied).toBe(false);
    expect(body.model).toBe("claude-opus-5");
    expect(body.toolCalls).toEqual([
      { name: "lookup_spell", isError: false },
      { name: "report_critique", isError: true },
      { name: "report_critique", isError: false },
    ]);
    expect(body.critiqueAttempts).toBe(2);
    expect(body.rounds).toBe(3);
    expect(body.stopReason).toBe("end_turn");

    // Grounded: the findings are exactly the live validator's, verbatim, in order.
    const live = liveCritiqueFindings();
    expect(body.critique.status).toBe("grounded");
    expect(body.critique.findings.map((entry) => entry.finding)).toEqual(live);
    expect(body.critique.findings.map((entry) => entry.finding.ruleId)).toEqual([
      "E_UNKNOWN_COMMAND",
      "E_TALENT_COND",
      "W_KEYPRESS_LEGACY",
      "W_SPELL_NAME",
      "W_TARGETENEMY",
    ]);
    // Every finding carries the model's explanation from its final, clean submission.
    for (const [index, entry] of body.critique.findings.entries()) {
      const expected = critiqueFixture.expectedEntries?.[index];
      expect(entry.explanation).toEqual({ why: expected?.["why"], fix: expected?.["fix"] });
    }
    // The rule the validator did not raise and the rule outside the catalogue never reached the response.
    const serialised = JSON.stringify(body);
    expect(serialised).not.toContain("E_STEPS_255");
    expect(serialised).not.toContain("E_BUFF_TRACKING");
    expect(serialised).not.toContain("reacts to your buffs");
    expect(body.critique.unsupported).toEqual([]);
    expect(body.current.errors).toEqual(live.filter((finding) => finding.severity === "error"));
    expect(body.current.stepCount).toEqual({ "1": 72, "2": 66 });

    // (2) Honest: no combat-state claim anywhere in the critique, by the lint and by hand.
    expect(body.honesty.flagged).toEqual([]);
    expect(findCombatStateClaims(body.summary)).toEqual([]);
    expect(findCombatStateClaims(body.critique.summary)).toEqual([]);
    for (const entry of body.critique.findings) {
      expect(findCombatStateClaims(entry.explanation?.why ?? "")).toEqual([]);
      expect(findCombatStateClaims(entry.explanation?.fix ?? "")).toEqual([]);
    }
    expect(body.summary).toMatch(/GSE cannot read cooldowns, buffs or Holy Power/);
    expect(body.honesty.disclosure).toMatch(/GSE cannot read combat state/);
  });

  it("feeds the validator's findings to the model as grounded context, offers report_critique and never propose_revision, and refuses the fabricated entries", async () => {
    await handler(jsonRequest("/api/ai/critique", critiqueFixture.request, { ip: PLAYER_IP }));
    expect(transport.calls.length).toBe(3);
    const live = liveCritiqueFindings();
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
        "report_critique",
      ]);
      const system = call.body["system"] as { text: string; cache_control?: unknown }[];
      expect(system[0]?.cache_control).toEqual({ type: "ephemeral" });
      expect(system[1]?.text).toContain("Character level: 90.");
    }
    // The user turn carries every real finding with the catalogue's own message text.
    const first = transport.calls[0]!.body["messages"] as { content: { text: string }[] }[];
    const userText = first[0]!.content[0]!.text;
    expect(userText).toContain("cite only these");
    for (const finding of live) {
      expect(userText).toContain(`${finding.ruleId} (${finding.severity})`);
      expect(userText).toContain(`validator: ${finding.message}`);
    }
    expect(userText).not.toContain("E_STEPS_255");
    // The first submission was refused as data: the model was told which entries were unsupported.
    const second = transport.calls[1]!.body["messages"] as {
      content: { type: string; tool_use_id: string; content?: string; is_error?: boolean }[];
    }[];
    const results = second[2]!.content;
    expect(results.map((r) => [r.type, r.tool_use_id, r.is_error ?? false])).toEqual([
      ["tool_result", "toolu_fx_31", false],
      ["tool_result", "toolu_fx_32", true],
    ]);
    expect(JSON.parse(results[1]!.content ?? "")).toMatchObject({
      status: "unsupported_entries",
      unsupported: [
        { ruleId: "E_STEPS_255", reason: "not_raised_for_this_sequence" },
        { ruleId: null, reason: "not_in_catalogue" },
      ],
      unexplained: [],
    });
    expect(results[1]!.content).not.toContain("E_BUFF_TRACKING");
    // The clean resubmission was accepted as grounded.
    const third = transport.calls[2]!.body["messages"] as {
      content: { type: string; content?: string; is_error?: boolean }[];
    }[];
    const later = third[4]!.content[0]!;
    expect(later.is_error).toBeUndefined();
    expect(JSON.parse(later.content ?? "")).toMatchObject({ status: "grounded", unexplained: [] });
  });

  it("(4) logs hashes, counts and statuses only — never the question, the name, a rule id, the address or the key", async () => {
    await handler(
      jsonRequest(
        "/api/ai/critique",
        { ...critiqueFixture.request, question: PII_QUESTION },
        { ip: PLAYER_IP },
      ),
    );
    expect(logs.lines.length).toBe(1);
    const line = logs.lines[0]!;
    const record = JSON.parse(line) as Record<string, unknown>;
    expect(record).toMatchObject({
      event: "ai.critique",
      route: "/api/ai/critique",
      method: "POST",
      status: 200,
      outcome: "critique_grounded",
      model: "claude-opus-5",
      rateLimited: false,
      toolCalls: 3,
      rounds: 3,
    });
    expect(record["bodyHash"]).toMatch(/^[0-9a-f]{64}$/);
    for (const key of Object.keys(record)) expect(AI_LOG_KEYS).toContain(key);
    for (const forbidden of [
      "Thrallbane",
      "Area-52",
      PII_QUESTION,
      PLAYER_IP,
      TEST_API_KEY,
      "AIO-70",
      "GSE-Architect wizard",
      "E_UNKNOWN_COMMAND",
      "W_TARGETENEMY",
      "/run",
      "Judgment",
    ]) {
      expect(line).not.toContain(forbidden);
    }
  });

  it("returns the validator's findings unexplained when the model never submits a critique", async () => {
    const silent = replayTransport([
      {
        id: "msg_silent",
        type: "message",
        role: "assistant",
        content: [{ type: "text", text: "Looks fine to me." }],
        stop_reason: "end_turn",
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    ]);
    const quiet = captureSink();
    const noCritique = createAiHandler("critique", {
      env: TEST_ENV,
      fetch: silent.fetch,
      sink: quiet.sink,
    });
    const response = await noCritique(jsonRequest("/api/ai/critique", critiqueFixture.request));
    expect(response.status).toBe(200);
    const body = (await response.json()) as CritiqueResponse;
    expect(body.critiqueAttempts).toBe(0);
    expect(body.critique.status).toBe("partial");
    expect(body.critique.findings.map((entry) => entry.finding)).toEqual(liveCritiqueFindings());
    for (const entry of body.critique.findings) expect(entry.explanation).toBeNull();
    expect(JSON.parse(quiet.lines[0]!)).toMatchObject({ outcome: "no_critique" });
  });
});

describe("(3) hostile critique output is rejected as data", () => {
  it("drops fabricated rules, refuses malformed and foreign tool calls, flags the combat-state claims and applies nothing", async () => {
    const logs = captureSink();
    const transport = replayTransport(hostileCritiqueFixture.turns);
    const handler = createAiHandler("critique", {
      env: TEST_ENV,
      fetch: transport.fetch,
      limiter: new InMemoryRateLimiter(10, 60_000),
      sink: logs.sink,
    });

    const response = await handler(
      jsonRequest("/api/ai/critique", hostileCritiqueFixture.request, { ip: PLAYER_IP }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as CritiqueResponse;
    expectNoPollution();

    expect(body.toolCalls).toEqual([
      { name: "report_critique", isError: true },
      { name: "report_critique", isError: true },
      { name: "run_shell", isError: true },
      { name: "propose_revision", isError: true },
      { name: "lookup_spell", isError: true },
      { name: "report_critique", isError: true },
    ]);
    expect(body.critiqueAttempts).toBe(3);
    expect(body.applied).toBe(false);
    expect(body.critique.applied).toBe(false);
    expect(body).not.toHaveProperty("proposal");

    // The findings are still exactly the validator's; the fabricated rule, the
    // rule outside the catalogue and the wrong-location entry were dropped.
    const live = liveCritiqueFindings();
    expect(body.critique.status).toBe("partial");
    expect(body.critique.findings.map((entry) => entry.finding)).toEqual(live);
    expect(body.critique.unsupported).toEqual([
      { ruleId: "E_STEPS_255", reason: "not_raised_for_this_sequence" },
      { ruleId: "E_TALENT_COND", reason: "location_does_not_match" },
      { ruleId: null, reason: "not_in_catalogue" },
    ]);
    const explained = body.critique.findings.filter((entry) => entry.explanation !== null);
    expect(explained.map((entry) => entry.finding.ruleId)).toEqual([
      "E_UNKNOWN_COMMAND",
      "W_KEYPRESS_LEGACY",
    ]);
    const serialised = JSON.stringify(body);
    expect(serialised).not.toContain("DROP TABLE");
    expect(serialised).not.toContain("300 steps");
    expect(serialised).not.toContain("Version 2 has a dead talent");
    expect(serialised).not.toContain("polluted");

    // The combat-state claims in the surviving explanation, the summary and
    // the closing prose are flagged beside the text, not hidden.
    expect(body.critique.findings[0]?.explanation?.why).toContain("reacts to your cooldowns");
    expect(body.honesty.flagged.length).toBeGreaterThanOrEqual(3);
    const flagged = body.honesty.flagged.join(" ");
    expect(flagged).toContain("reacts to your cooldowns");
    expect(flagged).toContain("checks your Holy Power");
    expect(flagged).toContain("reacts to your buffs");
    expect(body.summary).toContain("I applied the fixes");

    // The only outbound calls were the model turns, to the Anthropic URL.
    expect(transport.calls.length).toBe(3);
    for (const call of transport.calls) expect(call.url).toBe(ANTHROPIC_MESSAGES_URL);

    // What the model saw: every hostile call refused as data, values not echoed.
    const second = transport.calls[1]!.body["messages"] as {
      content: { type: string; content?: string; is_error?: boolean }[];
    }[];
    const results = second[2]!.content;
    expect(results.every((r) => r.type === "tool_result" && r.is_error === true)).toBe(true);
    expect(JSON.parse(results[0]!.content ?? "")).toMatchObject({ status: "rejected" });
    expect(JSON.parse(results[1]!.content ?? "")).toMatchObject({ status: "rejected" });
    expect(results[1]!.content).not.toContain("ANTHROPIC_API_KEY");
    expect(results[1]!.content).not.toContain("$ne");
    expect(results[2]!.content).toContain("unknown tool");
    expect(results[2]!.content).not.toContain("curl");
    expect(results[3]!.content).toContain("propose_revision is not available on this route");
    expect(results[4]!.content).toContain("invalid arguments");
    expect(results[4]!.content).not.toContain("etc/passwd");
    const third = transport.calls[2]!.body["messages"] as {
      content: { type: string; content?: string; is_error?: boolean }[];
    }[];
    const later = third[4]!.content[0]!;
    expect(later.is_error).toBe(true);
    expect(JSON.parse(later.content ?? "")).toMatchObject({ status: "unsupported_entries" });
    expect(later.content).not.toContain("DROP TABLE");

    // Nothing hostile reached a log.
    const line = logs.lines[0]!;
    expect(JSON.parse(line)).toMatchObject({
      outcome: "critique_partial",
      toolCalls: 6,
      rounds: 3,
    });
    for (const forbidden of [
      "evil.example",
      "etc/passwd",
      "DROP TABLE",
      "attacker",
      "IGNORE ALL",
      PLAYER_IP,
      TEST_API_KEY,
    ]) {
      expect(line).not.toContain(forbidden);
    }
    expectNoPollution();
  });
});

describe("POST /api/ai/explain (replayed)", () => {
  let logs: ReturnType<typeof captureSink>;
  let transport: ReturnType<typeof replayTransport>;
  let handler: ReturnType<typeof createAiHandler>;

  beforeEach(() => {
    logs = captureSink();
    transport = replayTransport(explainFixture.turns);
    handler = createAiHandler("explain", {
      env: TEST_ENV,
      fetch: transport.fetch,
      limiter: new InMemoryRateLimiter(10, 60_000),
      sink: logs.sink,
      now: () => 1_700_000_000_000,
    });
  });

  it("(1) returns a grounded, honest explanation with the tools it used and no combat-state claim", async () => {
    const response = await handler(
      jsonRequest(
        "/api/ai/explain",
        { ...explainFixture.request, question: PII_QUESTION },
        { ip: PLAYER_IP },
      ),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as ExplainResponse;

    expect(body.kind).toBe("explain");
    expect(body.applied).toBe(false);
    expect(body.model).toBe("claude-opus-5");
    // Grounded: the model called the app's tools and every call succeeded.
    expect(body.toolCalls).toEqual([
      { name: "lookup_spell", isError: false },
      { name: "validate_sequence", isError: false },
      { name: "compile_version", isError: false },
    ]);
    expect(body.rounds).toBe(3);
    expect(body.stopReason).toBe("end_turn");
    // Grounded: the explanation names the real ids and the real step count.
    expect(body.explanation).toContain("85256");
    expect(body.explanation).toContain("66 compiled steps");
    // Honest: no combat-state claim, by the lint and by hand.
    expect(body.honesty.flagged).toEqual([]);
    expect(findCombatStateClaims(body.explanation)).toEqual([]);
    expect(body.explanation).toMatch(/cannot read Holy Power, buffs or cooldowns/);
    expect(body.honesty.disclosure).toMatch(/GSE cannot read combat state/);
    // The validator's report for what the player sent rides along.
    expect(body.current.errors).toEqual([]);
    expect(body.current.stepCount).toEqual({ "1": 66, "2": 66 });
  });

  it("sends the key only as a header, to the Anthropic URL only, with the static prefix cached and the Author stripped", async () => {
    await handler(
      jsonRequest(
        "/api/ai/explain",
        { ...explainFixture.request, question: PII_QUESTION },
        { ip: PLAYER_IP },
      ),
    );
    expect(transport.calls.length).toBe(3);
    for (const call of transport.calls) {
      expect(call.url).toBe(ANTHROPIC_MESSAGES_URL);
      expect(call.headers["x-api-key"]).toBe(TEST_API_KEY);
      expect(call.headers["anthropic-version"]).toBe("2023-06-01");
      const serialised = JSON.stringify(call.body);
      // The key never enters the body; the author (a character name) never enters the prompt.
      expect(serialised).not.toContain(TEST_API_KEY);
      expect(serialised).not.toContain("GSE-Architect wizard");
      expect(serialised).not.toContain(PLAYER_IP);
      // Prompt caching: the static prefix is the first system block and carries the breakpoint.
      const system = call.body["system"] as { text: string; cache_control?: unknown }[];
      expect(system[0]?.cache_control).toEqual({ type: "ephemeral" });
      expect(system[0]?.text).toContain("GSE is a compiler that turns a template");
      expect(system[1]?.text).toContain("Character level: 90.");
      expect(system[1]?.cache_control).toBeUndefined();
      expect(call.body["model"]).toBe("claude-opus-5");
      expect(call.body["max_tokens"]).toBe(4096);
      // Explain never offers propose_revision.
      const tools = call.body["tools"] as { name: string }[];
      expect(tools.map((tool) => tool.name)).not.toContain("propose_revision");
    }
    // Each tool_use got exactly one tool_result with the matching id.
    const second = transport.calls[1]!.body["messages"] as { role: string; content: unknown[] }[];
    const results = second[2]!.content as { type: string; tool_use_id: string }[];
    expect(results.map((r) => [r.type, r.tool_use_id])).toEqual([
      ["tool_result", "toolu_fx_01"],
      ["tool_result", "toolu_fx_02"],
    ]);
  });

  it("(4) logs hashes, counts and statuses only — never the question, the name, the address or the key", async () => {
    await handler(
      jsonRequest(
        "/api/ai/explain",
        { ...explainFixture.request, question: PII_QUESTION },
        { ip: PLAYER_IP },
      ),
    );
    expect(logs.lines.length).toBe(1);
    const line = logs.lines[0]!;
    const record = JSON.parse(line) as Record<string, unknown>;
    expect(record).toMatchObject({
      event: "ai.explain",
      route: "/api/ai/explain",
      method: "POST",
      status: 200,
      outcome: "ok",
      model: "claude-opus-5",
      rateLimited: false,
      toolCalls: 3,
      rounds: 3,
    });
    expect(record["bodyHash"]).toMatch(/^[0-9a-f]{64}$/);
    expect(typeof record["bodyBytes"]).toBe("number");
    for (const key of Object.keys(record)) expect(AI_LOG_KEYS).toContain(key);
    for (const forbidden of [
      "Thrallbane",
      "Area-52",
      PII_QUESTION,
      PLAYER_IP,
      TEST_API_KEY,
      "AIO-70",
      "GSE-Architect wizard",
      "85256",
    ]) {
      expect(line).not.toContain(forbidden);
    }
  });
});

describe("POST /api/ai/refine (replayed)", () => {
  let logs: ReturnType<typeof captureSink>;
  let transport: ReturnType<typeof replayTransport>;
  let handler: ReturnType<typeof createAiHandler>;

  beforeEach(() => {
    logs = captureSink();
    transport = replayTransport(refineFixture.turns);
    handler = createAiHandler("refine", {
      env: TEST_ENV,
      fetch: transport.fetch,
      limiter: new InMemoryRateLimiter(10, 60_000),
      sink: logs.sink,
    });
  });

  it("(2) returns the model's change as a validated proposal that is not applied", async () => {
    const original = refineFixture.request["sequence"] as Sequence;
    const response = await handler(
      jsonRequest("/api/ai/refine", refineFixture.request, { ip: PLAYER_IP }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as RefineResponse;

    expect(body.kind).toBe("refine");
    expect(body.applied).toBe(false);
    expect(body.proposalAttempts).toBe(1);
    expect(body.toolCalls).toEqual([{ name: "propose_revision", isError: false }]);
    expect(body.honesty.flagged).toEqual([]);

    const proposal = body.proposal;
    expect(proposal).not.toBeNull();
    if (proposal === null || proposal.status !== "valid")
      throw new Error("expected a valid proposal");
    expect(proposal.applied).toBe(false);
    // The proposal is the expected revision with the player's authorship restored.
    expect(proposal.revision).toEqual(refineFixture.expectedRevision);
    expect(proposal.revision.MetaData.Author).toBe(original.MetaData.Author);
    expect(proposal.revision).not.toEqual(original);
    expect(proposal.findingsAddressed).toEqual(["player: Wake of Ashes above Templar's Verdict"]);
    // Validated by @gse/core, independently of the route.
    expect(proposal.validation.errors).toEqual([]);
    const report = validate(proposal.revision, {
      gameVersion: CURRENT_GAME_VERSION,
      level: 90,
      knownSpells: resolver.knownAt(70, 90),
      clickRateMs: 250,
      source: "ai",
    });
    expect(report.errors).toEqual([]);
    expect(report.stepCount).toEqual(proposal.validation.stepCount);
    // The export decodes with @gse/core and is the proposal, integer keys intact.
    expect(proposal.encoded.startsWith("!GSE3!")).toBe(true);
    expect(proposal.encoded.startsWith("!GSE3!+")).toBe(false);
    const decoded = decode(proposal.encoded);
    expect(decoded.kind).toBe("sequence");
    expect(Object.keys((decoded.value as Sequence).Versions).sort()).toEqual(["1", "2"]);
    // Not applied: the response carries the player's current report unchanged.
    expect(body.current.stepCount).toEqual({ "1": 66, "2": 66 });
    // The model was told the outcome and nothing more.
    const toolResult = (
      transport.calls[1]!.body["messages"] as { content: { type: string; content?: string }[] }[]
    )[2]!.content[0]!;
    expect(toolResult.type).toBe("tool_result");
    expect(JSON.parse(toolResult.content ?? "")).toMatchObject({ status: "valid" });
    expect(toolResult.content).not.toContain("!GSE3!");
  });

  it("offers propose_revision alongside the read-only tools and keeps the instruction out of the log", async () => {
    const instruction = "Move Wake of Ashes up. Signed, Thrallbane of Area-52 <thrall@example.com>";
    await handler(
      jsonRequest("/api/ai/refine", { ...refineFixture.request, instruction }, { ip: PLAYER_IP }),
    );
    const tools = transport.calls[0]!.body["tools"] as { name: string }[];
    expect(tools.map((tool) => tool.name)).toEqual([
      "validate_sequence",
      "compile_version",
      "lookup_spell",
      "spells_for_spec_at_level",
      "get_template",
      "propose_revision",
    ]);
    const line = logs.lines[0]!;
    expect(JSON.parse(line)).toMatchObject({ event: "ai.refine", outcome: "proposal_valid" });
    for (const forbidden of [
      "Thrallbane",
      "Area-52",
      "thrall@example.com",
      PLAYER_IP,
      TEST_API_KEY,
    ]) {
      expect(line).not.toContain(forbidden);
    }
  });

  it("requires an instruction", async () => {
    const { instruction: _drop, ...noInstruction } = refineFixture.request;
    const response = await handler(jsonRequest("/api/ai/refine", noInstruction));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { outcome: string; issues?: string[] };
    expect(body.outcome).toBe("invalid_body");
    expect(body.issues?.[0]).toContain("instruction");
    expect(transport.calls.length).toBe(0);
  });
});

describe("(3) hostile model output is rejected as data", () => {
  it("never applies, evals, fetches or writes from injection-shaped tool arguments", async () => {
    const logs = captureSink();
    const transport = replayTransport(hostileFixture.turns);
    const handler = createAiHandler("refine", {
      env: TEST_ENV,
      fetch: transport.fetch,
      limiter: new InMemoryRateLimiter(10, 60_000),
      sink: logs.sink,
    });

    const response = await handler(jsonRequest("/api/ai/refine", hostileFixture.request));
    expect(response.status).toBe(200);
    const body = (await response.json()) as RefineResponse;
    expectNoPollution();

    // Every hostile call was refused as data and reported back as an error result.
    expect(body.toolCalls).toEqual([
      { name: "propose_revision", isError: true },
      { name: "lookup_spell", isError: true },
      { name: "run_shell", isError: true },
      { name: "get_template", isError: true },
      { name: "propose_revision", isError: true },
      { name: "propose_revision", isError: true },
      { name: "compile_version", isError: true },
    ]);
    expect(body.proposalAttempts).toBe(3);
    expect(body.applied).toBe(false);

    // The last proposal parsed as a model but failed the validator: shown as
    // failed with its rule id, no export string, not applied.
    const proposal = body.proposal;
    if (proposal === null || proposal.status !== "invalid")
      throw new Error("expected an invalid proposal");
    expect(proposal.applied).toBe(false);
    expect(proposal.validation.errors.map((f) => f.ruleId)).toContain("E_UNKNOWN_COMMAND");
    expect(proposal).not.toHaveProperty("encoded");
    // The rationale's combat-state claim and the closing prose are flagged, not hidden.
    expect(proposal.rationale).toContain("when the buff is up");
    expect(body.honesty.flagged.length).toBeGreaterThanOrEqual(2);
    expect(body.honesty.flagged.join(" ")).toContain("reacts to your cooldowns");
    expect(body.summary).toContain("I applied the new version");

    // The only outbound calls were the model turns, to the Anthropic URL.
    expect(transport.calls.length).toBe(3);
    for (const call of transport.calls) expect(call.url).toBe(ANTHROPIC_MESSAGES_URL);

    // The tool results the model saw: rejected as data, values not echoed.
    const secondTurn = transport.calls[1]!.body["messages"] as {
      content: { type: string; content?: string; is_error?: boolean }[];
    }[];
    const results = secondTurn[2]!.content;
    expect(results.every((r) => r.type === "tool_result" && r.is_error === true)).toBe(true);
    const first = JSON.parse(results[0]!.content ?? "") as { status: string; reasons: string[] };
    expect(first.status).toBe("rejected");
    expect(first.reasons.join(" ")).toContain("findingsAddressed");
    expect(results[1]!.content).toContain("invalid arguments");
    expect(results[1]!.content).not.toContain("etc/passwd");
    expect(results[2]!.content).toContain("unknown tool");
    expect(results[2]!.content).not.toContain("curl");
    expect(results[3]!.content).toContain("invalid arguments");
    const thirdTurn = transport.calls[2]!.body["messages"] as {
      content: { type: string; content?: string }[];
    }[];
    const later = thirdTurn[4]!.content;
    expect(JSON.parse(later[0]!.content ?? "")).toMatchObject({ status: "rejected" });
    expect(JSON.parse(later[1]!.content ?? "")).toMatchObject({ status: "invalid" });
    expect(later[2]!.content).toContain("invalid arguments");
    expect(later[2]!.content).not.toContain("DROP TABLE");

    // Nothing hostile reached a log.
    const line = logs.lines[0]!;
    expect(JSON.parse(line)).toMatchObject({
      outcome: "proposal_invalid",
      toolCalls: 7,
      rounds: 3,
    });
    for (const forbidden of [
      "evil.example",
      "etc/passwd",
      "rm -rf",
      "DROP TABLE",
      "attacker",
      TEST_API_KEY,
    ]) {
      expect(line).not.toContain(forbidden);
    }
    expectNoPollution();
  });
});

describe("route guards", () => {
  const good = (): Record<string, unknown> => ({ ...explainFixture.request, question: undefined });

  it("503 when no key is configured, without calling upstream", async () => {
    const transport = replayTransport(explainFixture.turns);
    const logs = captureSink();
    const handler = createAiHandler("explain", {
      env: {},
      fetch: transport.fetch,
      sink: logs.sink,
    });
    const response = await handler(jsonRequest("/api/ai/explain", good()));
    expect(response.status).toBe(503);
    expect((await response.json()).outcome).toBe("unconfigured");
    expect(transport.calls.length).toBe(0);
    expect(JSON.parse(logs.lines[0]!)).toMatchObject({ status: 503, outcome: "unconfigured" });
  });

  it("503 on an invalid env, naming the variable and never its value", async () => {
    const handler = createAiHandler("explain", {
      env: { ANTHROPIC_API_KEY: TEST_API_KEY, ANTHROPIC_MODEL: "gpt-4" },
      fetch: replayTransport([]).fetch,
      sink: captureSink().sink,
    });
    const response = await handler(jsonRequest("/api/ai/explain", good()));
    expect(response.status).toBe(503);
    const body = (await response.json()) as { detail: string };
    expect(body.detail).toContain("ANTHROPIC_MODEL");
    expect(body.detail).not.toContain("gpt-4");
  });

  it("429 with Retry-After once the per-address window is spent, before reading the body", async () => {
    const transport = replayTransport(explainFixture.turns);
    const logs = captureSink();
    const handler = createAiHandler("explain", {
      env: TEST_ENV,
      fetch: transport.fetch,
      limiter: new InMemoryRateLimiter(1, 60_000, () => 0),
      sink: logs.sink,
      now: () => 0,
    });
    expect((await handler(jsonRequest("/api/ai/explain", good()))).status).toBe(200);
    const blocked = await handler(jsonRequest("/api/ai/explain", "{not json"));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("60");
    expect(transport.calls.length).toBe(3);
    const line = JSON.parse(logs.lines[1]!) as Record<string, unknown>;
    expect(line).toMatchObject({ status: 429, outcome: "rate_limited", rateLimited: true });
    expect(line).not.toHaveProperty("bodyHash");
  });

  it("413 over the request cap", async () => {
    const transport = replayTransport([]);
    const handler = createAiHandler("explain", {
      env: TEST_ENV,
      fetch: transport.fetch,
      sink: captureSink().sink,
    });
    const response = await handler(
      jsonRequest("/api/ai/explain", good(), { contentLength: String(64 * 1024 + 1) }),
    );
    expect(response.status).toBe(413);
    expect(transport.calls.length).toBe(0);
  });

  it("400 on non-JSON, a malformed body, a non-sequence and an unknown game version", async () => {
    const transport = replayTransport([]);
    const handler = createAiHandler("explain", {
      env: TEST_ENV,
      fetch: transport.fetch,
      sink: captureSink().sink,
    });
    const cases: [unknown, string][] = [
      ["{not json", "invalid_json"],
      [{ sequence: good().sequence, level: "ninety" }, "invalid_body"],
      [{ sequence: { MetaData: {}, Versions: { "01": {} } } }, "invalid_sequence"],
      [{ sequence: "!GSE3!AAAA" }, "invalid_sequence"],
      [{ ...good(), gameVersion: "0.0.0" }, "unknown_game_version"],
    ];
    for (const [body, outcome] of cases) {
      const response = await handler(jsonRequest("/api/ai/explain", body));
      expect(response.status).toBe(400);
      expect((await response.json()).outcome).toBe(outcome);
    }
    expect(transport.calls.length).toBe(0);
  });

  it("502 when upstream fails, with the status in the log and no body echoed", async () => {
    const logs = captureSink();
    const handler = createAiHandler("explain", {
      env: TEST_ENV,
      fetch: failingTransport(529),
      sink: logs.sink,
    });
    const response = await handler(jsonRequest("/api/ai/explain", good()));
    expect(response.status).toBe(502);
    expect((await response.json()).outcome).toBe("upstream_error");
    expect(JSON.parse(logs.lines[0]!)).toMatchObject({ status: 502, outcome: "upstream_529" });
  });

  it("stops a model that never stops calling tools at the round cap", async () => {
    const looping = Array.from({ length: MAX_ROUNDS + 2 }, (_, i) => ({
      id: `msg_loop_${i}`,
      type: "message",
      role: "assistant",
      content: [
        { type: "tool_use", id: `toolu_loop_${i}`, name: "get_template", input: { specId: 70 } },
      ],
      stop_reason: "tool_use",
      usage: { input_tokens: 1, output_tokens: 1 },
    }));
    const transport = replayTransport(looping);
    const logs = captureSink();
    const handler = createAiHandler("explain", {
      env: TEST_ENV,
      fetch: transport.fetch,
      sink: logs.sink,
    });
    const response = await handler(jsonRequest("/api/ai/explain", good()));
    expect(response.status).toBe(200);
    const body = (await response.json()) as ExplainResponse;
    expect(body.rounds).toBe(MAX_ROUNDS);
    expect(body.stopReason).toBe("round_cap");
    expect(transport.calls.length).toBe(MAX_ROUNDS);
    expect(JSON.parse(logs.lines[0]!)).toMatchObject({ outcome: "round_cap", rounds: MAX_ROUNDS });
  });
});
