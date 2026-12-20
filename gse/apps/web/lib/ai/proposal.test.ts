import { decode, type Sequence } from "@gse/core";
import { generateBundle, getTemplate } from "@gse/rotations";
import { CURRENT_GAME_VERSION, createSpellResolver } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import { buildProposal, proposalToolResult } from "./proposal";

const resolver = createSpellResolver(CURRENT_GAME_VERSION);
const bundle = generateBundle({
  template: getTemplate(70)!,
  level: 90,
  habits: { cooldowns: true, aoe: false, pet: true, autoTarget: false },
  resolver,
})!;
const context = {
  validation: {
    gameVersion: CURRENT_GAME_VERSION,
    level: 90,
    knownSpells: resolver.knownAt(70, 90),
    clickRateMs: 250,
  },
};

describe("buildProposal", () => {
  it("passes a valid revision through schema, validator and codec, never applied", () => {
    const proposal = buildProposal(
      { revision: bundle.sequence, rationale: "as generated", findingsAddressed: ["none"] },
      context,
    );
    expect(proposal.status).toBe("valid");
    expect(proposal.applied).toBe(false);
    if (proposal.status !== "valid") return;
    expect(proposal.validation.errors).toEqual([]);
    expect(proposal.validation.stepCount).toEqual({ "1": 66, "2": 66 });
    // The export decodes to the proposal (the encoder adds the scanned Dependencies).
    const decoded = decode(proposal.encoded).value as Sequence;
    expect(decoded.Versions).toEqual(proposal.revision.Versions);
    expect(decoded.MetaData).toMatchObject({ Name: "AIO-70", Author: "GSE-Architect wizard" });
    expect(proposal.parseFindings).toEqual([]);
    expect(proposalToolResult(proposal)).toMatchObject({ isError: false });
  });

  it("restores the original author the prompt stripped", () => {
    const { Author: _author, ...metaData } = bundle.sequence.MetaData;
    const stripped: Sequence = { ...bundle.sequence, MetaData: metaData };
    const proposal = buildProposal(
      { revision: stripped, rationale: "" },
      { ...context, restoreAuthor: "GSE-Architect wizard" },
    );
    if (proposal.status !== "valid") throw new Error(proposal.status);
    expect(proposal.revision.MetaData.Author).toBe("GSE-Architect wizard");
  });

  it("preserves unknown keys the model kept", () => {
    const withUnknown = {
      ...bundle.sequence,
      MetaData: { ...bundle.sequence.MetaData, FutureField: { nested: [1, 2, 3] } },
      Versions: {
        ...bundle.sequence.Versions,
        "1": { ...bundle.sequence.Versions["1"], Foo: "bar" },
      },
    };
    const proposal = buildProposal({ revision: withUnknown, rationale: "" }, context);
    if (proposal.status !== "valid") throw new Error(proposal.status);
    expect((proposal.revision.MetaData as Record<string, unknown>)["FutureField"]).toEqual({
      nested: [1, 2, 3],
    });
    expect((decode(proposal.encoded).value as Sequence).Versions["1"]).toMatchObject({
      Foo: "bar",
    });
  });

  it("marks a revision the validator rejects as invalid, with rule ids and no export string", () => {
    const proposal = buildProposal(
      {
        revision: {
          MetaData: { Name: "x", SpecID: 70, GSEVersion: 3300 },
          Versions: {
            "1": {
              Actions: [{ Type: "Action", type: "macro", macro: "/run os.execute('rm -rf /')" }],
            },
          },
        },
        rationale: "trust me",
      },
      context,
    );
    expect(proposal.status).toBe("invalid");
    expect(proposal.applied).toBe(false);
    if (proposal.status !== "invalid") return;
    expect(proposal.validation.errors.map((f) => f.ruleId)).toContain("E_UNKNOWN_COMMAND");
    expect(proposal).not.toHaveProperty("encoded");
    expect(proposalToolResult(proposal)).toMatchObject({ isError: true });
  });

  it("rejects arguments that are not the tool's shape, naming paths not values", () => {
    const cases: unknown[] = [
      null,
      "!GSE3!AAAA",
      { rationale: 1 },
      { revision: {}, findingsAddressed: "not-an-array" },
      { revision: bundle.sequence, rationale: "x".repeat(5000) },
    ];
    for (const input of cases) {
      const proposal = buildProposal(input, context);
      expect(proposal.status).toBe("rejected");
      expect(proposal.applied).toBe(false);
      expect(proposal).not.toHaveProperty("revision");
      expect(proposal).not.toHaveProperty("encoded");
    }
  });

  it("rejects a revision that is not a sequence model, including a protected one", () => {
    const cases: unknown[] = [
      "!GSE3!+AAAA",
      { MetaData: {}, Versions: { "01": {} } },
      { MetaData: {}, Versions: { constructor: {} } },
      { MetaData: { noExport: true }, Versions: { "1": { Actions: [] } } },
      { Sequences: {} },
    ];
    for (const revision of cases) {
      const proposal = buildProposal({ revision, rationale: "" }, context);
      expect(proposal.status).toBe("rejected");
      expect(proposal).not.toHaveProperty("encoded");
    }
    expect(Object.prototype).not.toHaveProperty("polluted");
  });

  it("drops an own __proto__ key with a finding rather than honouring it", () => {
    const hostile = JSON.parse(
      JSON.stringify({ revision: bundle.sequence, rationale: "" }).replace(
        '"MetaData":{',
        '"MetaData":{"__proto__":{"polluted":true},',
      ),
    ) as unknown;
    const proposal = buildProposal(hostile, context);
    expect(proposal.status).toBe("valid");
    if (proposal.status !== "valid") return;
    expect(proposal.parseFindings.map((f) => f.ruleId)).toEqual(["W_PROTO_KEY_DROPPED"]);
    expect(Object.prototype).not.toHaveProperty("polluted");
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });
});
