import { decode, validate, type Version } from "@gse/core";
import { CURRENT_GAME_VERSION } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import { generateAddonPack } from "@/lib/addon-pack";

import { buildFileArtifact, buildPackArtifact, exportFileName } from "./export-artifacts";
import { buildExport, type ExportSuccess } from "./export-gse";
import { sequenceBody } from "./gse-strings";

function readySequence(): ExportSuccess {
  const outcome = buildExport(sequenceBody());
  if (!outcome.ok) throw new Error(`expected a successful export: ${outcome.message}`);
  return outcome;
}

const resolveEmbedAsEmpty = (): Version => ({ Actions: [] });

describe("export artifacts (M9-03)", () => {
  it("names the file from a sanitised creation name", () => {
    expect(exportFileName("Ret single-target")).toBe("Ret_single_target.gse.txt");
    expect(exportFileName("")).toBe("GSE_Pack.gse.txt");
  });

  it("builds a plain-text file of the !GSE3! string that decodes and validates", async () => {
    const outcome = readySequence();
    const file = buildFileArtifact("Ret single-target", outcome);

    expect(file.name).toBe("Ret_single_target.gse.txt");
    expect(file.blob.type).toContain("text/plain");

    const text = await file.blob.text();
    expect(text).toBe(outcome.encoded);
    expect(text.startsWith("!GSE3!")).toBe(true);
    expect(text.startsWith("!GSE3!+")).toBe(false);

    const decoded = decode(text);
    const report = validate(decoded.value, {
      gameVersion: CURRENT_GAME_VERSION,
      source: "editor",
      resolveEmbed: resolveEmbedAsEmpty,
    });
    expect(report.errors).toHaveLength(0);
  });

  it("builds an addon-pack zip whose embedded string is a valid !GSE3! export", async () => {
    const outcome = readySequence();
    const artifact = buildPackArtifact("Ret single-target", outcome);

    expect(artifact.name.endsWith(".zip")).toBe(true);
    expect(artifact.blob.type).toBe("application/zip");
    expect(artifact.blob.size).toBeGreaterThan(0);

    // The pack the artifact wraps embeds a decode+validate-clean !GSE3! string.
    const pack = generateAddonPack(
      [{ kind: outcome.kind, name: "Ret single-target", body: outcome.body }],
      {
        packName: "Ret single-target",
      },
    );
    expect(pack.entries).toHaveLength(1);
    const embedded = pack.entries[0]!.encoded;
    expect(embedded.startsWith("!GSE3!")).toBe(true);
    expect(embedded.startsWith("!GSE3!+")).toBe(false);
    const decoded = decode(embedded);
    const report = validate(decoded.value, {
      gameVersion: CURRENT_GAME_VERSION,
      source: "editor",
      resolveEmbed: resolveEmbedAsEmpty,
    });
    expect(report.errors).toHaveLength(0);
    expect(artifact.name).toBe(`${pack.folderName}.zip`);
  });
});
