/**
 * Generate `data/<game_version>/` from wago.tools DB2 CSV exports.
 *
 * Two explicit steps, never run by CI or a test (see `.claude/rules/game-data.md`):
 *
 *   pnpm --filter wow-data fetch    # download DB2 CSVs into .cache/<build>/ (network)
 *   pnpm --filter wow-data generate # join the cache into data/<game_version>/
 *
 * The `fetch` step is the ONLY place in the repository that touches the
 * network. `generate` reads the gitignored cache and writes committed data;
 * tests replay the committed data and never fetch.
 *
 * ## Derivation ("spells for spec S", recipe steps 1–8 of docs/DATA_SOURCES.md)
 *
 * For each of the 40 GSE specs (`src/specs.ts`):
 *   - class-baseline spells: every `SkillLineAbility` row on the class's kit
 *     `SkillLine` (detected by exact-`ClassMask` majority vote), joined to
 *     `SpellLevels` (DifficultyID 0, `SpellLevel` then `BaseLevel`) for the
 *     learn level;
 *   - spec spells: every `SpecializationSpells` row for the spec id;
 *   - names from `SpellName`, icons from `SpellMisc.SpellIconFileDataID`
 *     (first DifficultyID 0 row).
 *
 * The talent-tree join (docs/DATA_SOURCES.md steps 9–10) is deliberately out
 * of scope here: `docs/IMPLEMENTATION_PLAN.md` §7 and `data/README.md` fix the
 * five-file layout below to the class-baseline/spec derivation, and it has no
 * slot for per-node evidence. `packages/rotations` keeps its own talent-aware
 * fixtures (`scripts/extract_spell_fixture.py`) for grading templates.
 *
 * ## Output (`data/<game_version>/`, see `data/README.md`)
 *
 *   classes.json      class id → { name, slug }
 *   specs.json        spec id → { classId, name, role }
 *   spells.json       spell id → { name }
 *   spell-levels.json spell id → { level, classId? | specId? }
 *   icons.json        spell id → { iconFileId }
 *   BUILD.json        { gameVersion, wagoBuild, generatedAt, tables[] }
 *
 * Icons store the file id only; the CDN URL is built at render time. Blizzard
 * image assets are never committed (`AGENTS.md`: licensing stop-and-ask).
 *
 * ## Rules this script keeps
 *
 *   - Versioned, never overwritten: a new patch is a new directory; the
 *     generator only ever writes the one version it is given and never touches
 *     any other `data/<version>/` directory.
 *   - Never hand-edit the output. A wrong value is a bug here; fix and rerun.
 *   - `src/specs.ts` is identity, hand-maintained against GSE, not generated.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { argv, exit, stderr, stdout } from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { CLASSES, SPECS } from "../src/specs.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = join(HERE, "..");
const CACHE_ROOT = join(PACKAGE_ROOT, ".cache");
const DATA_ROOT = join(PACKAGE_ROOT, "data");

/** DB2 tables the generator reads. Also written into BUILD.json. */
const TABLES = [
  "ChrClasses",
  "ChrSpecialization",
  "SkillLine",
  "SkillRaceClassInfo",
  "SkillLineAbility",
  "SpellLevels",
  "SpecializationSpells",
  "SpellName",
  "SpellMisc",
] as const;

/** `SkillLine.CategoryID` for a class's own skill line ("Class Skills"). */
const CLASS_SKILL_CATEGORY = "7";

const WAGO_CSV = (table: string, build: string) =>
  `https://wago.tools/db2/${table}/csv?build=${build}`;
const WAGO_LATEST = "https://wago.tools/api/builds/wow/latest";
/** A browser-like UA, per docs/DATA_SOURCES.md (the CSV route is not bot-gated but this is kept for parity). */
const USER_AGENT = "Mozilla/5.0 (GSE-Architect wow-data generator)";

/** SpellMisc.Attributes_0 bit 6: the spell is passive (never pressed). */
const PASSIVE_ATTRIBUTE = 0x40;
/** ChrSpecialization.Role → label. Blizzard enum: 0 tank, 1 healer, 2 damage. */
const ROLE_LABELS: Readonly<Record<string, string>> = { "0": "tank", "1": "healer", "2": "damage" };

export type Row = Record<string, string>;

// --------------------------------------------------------------------------
// CSV
// --------------------------------------------------------------------------

/**
 * Parse RFC-4180 CSV: quoted fields, doubled quotes, embedded commas and
 * newlines, CRLF or LF. Yields one string[] per record including the header.
 */
function* iterCells(text: string): Generator<string[]> {
  let field = "";
  let row: string[] = [];
  let inQuotes = false;
  let sawAny = false;
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }
    if (c === '"') {
      inQuotes = true;
      sawAny = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
      sawAny = true;
    } else if (c === "\r") {
      // swallow; the \n handles the row break
    } else if (c === "\n") {
      row.push(field);
      yield row;
      row = [];
      field = "";
      sawAny = false;
    } else {
      field += c;
      sawAny = true;
    }
  }
  if (sawAny || field.length > 0 || row.length > 0) {
    row.push(field);
    yield row;
  }
}

/** Yield each data row of a CSV as a `header → value` record. */
export function* iterRecords(text: string): Generator<Row> {
  const rows = iterCells(text);
  const first = rows.next();
  if (first.done) return;
  const header = first.value;
  for (const cells of rows) {
    const record: Row = {};
    for (let i = 0; i < header.length; i++) record[header[i] as string] = cells[i] ?? "";
    yield record;
  }
}

function loadCsvText(buildDir: string, table: string): string {
  const path = join(buildDir, `${table}.csv`);
  if (!existsSync(path)) {
    throw new Error(`missing ${path} — run \`pnpm --filter wow-data fetch --build <build>\` first`);
  }
  return readFileSync(path, "utf8");
}

function loadRecords(buildDir: string, table: string): Row[] {
  return [...iterRecords(loadCsvText(buildDir, table))];
}

// --------------------------------------------------------------------------
// Derivation
// --------------------------------------------------------------------------

/** Learn level from a spell's DifficultyID 0 SpellLevels row, or null. */
export function learnLevel(levelsBySpell: Map<string, Row>, spellId: string): number | null {
  const row = levelsBySpell.get(spellId);
  if (!row) return null;
  const spellLevel = Number.parseInt(row.SpellLevel ?? "0", 10);
  if (spellLevel > 0) return spellLevel;
  const baseLevel = Number.parseInt(row.BaseLevel ?? "0", 10);
  if (baseLevel > 0) return baseLevel;
  return null;
}

/**
 * The class's kit `SkillLine`, read authoritatively rather than by the fragile
 * exact-`ClassMask` majority vote of docs/DATA_SOURCES.md recipe step 2 (that
 * vote picks the shared placeholder line 810 for Hunter/Priest/Druid and the
 * Dracthyr racial line 2808 for Evoker — see the 2026-09-14 breakage-log
 * entry). `SkillRaceClassInfo` maps a class bit to its skill lines; the class
 * kit is the one in the "Class Skills" category (`CategoryID == 7`) whose
 * display name is the class name (which also separates Death Knight's kit 796
 * from its Runeforging line 960, both category 7).
 */
export function detectClassSkillLine(
  skillRaceClassInfo: Row[],
  skillLineById: Map<string, Row>,
  classId: number,
  className: string,
): string {
  const classBit = 1 << (classId - 1);
  const matches = new Set<string>();
  for (const row of skillRaceClassInfo) {
    if (Number.parseInt(row.ClassMask ?? "0", 10) !== classBit) continue;
    const line = skillLineById.get(row.SkillID as string);
    if (!line) continue;
    if (line.CategoryID === CLASS_SKILL_CATEGORY && line.DisplayName_lang === className) {
      matches.add(row.SkillID as string);
    }
  }
  const ranked = [...matches].sort((a, b) => Number(a) - Number(b));
  const winner = ranked[0];
  if (winner === undefined) {
    throw new Error(
      `no "${className}" class SkillLine (category ${CLASS_SKILL_CATEGORY}) for classId ${classId}`,
    );
  }
  if (ranked.length > 1) {
    throw new Error(`ambiguous class SkillLine for classId ${classId}: ${ranked.join(", ")}`);
  }
  return winner;
}

interface Provenance {
  level: number | null;
  classId?: number;
  specId?: number;
}

interface Generated {
  classes: Record<string, { name: string; slug: string }>;
  specs: Record<string, { classId: number; name: string; role: string }>;
  spells: Record<string, { name: string }>;
  spellLevels: Record<string, Provenance>;
  icons: Record<string, { iconFileId: number }>;
  build: { gameVersion: string; wagoBuild: string; generatedAt: string; tables: string[] };
  log: string[];
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The game version (`12.1.0`) from a wago build string (`12.1.0.69814`). */
export function gameVersionOf(build: string): string {
  return build.split(".").slice(0, 3).join(".");
}

export function generate(buildDir: string, wagoBuild: string, gameVersion: string): Generated {
  const log: string[] = [];

  const chrClasses = loadRecords(buildDir, "ChrClasses");
  const chrSpec = loadRecords(buildDir, "ChrSpecialization");
  const skillLine = loadRecords(buildDir, "SkillLine");
  const skillRaceClassInfo = loadRecords(buildDir, "SkillRaceClassInfo");
  const skillLineAbility = loadRecords(buildDir, "SkillLineAbility");
  const specializationSpells = loadRecords(buildDir, "SpecializationSpells");
  const spellName = loadRecords(buildDir, "SpellName");

  const skillLineById = new Map(skillLine.map((r) => [r.ID as string, r]));

  const namesById = new Map<string, string>(
    spellName.map((r) => [r.ID as string, r.Name_lang as string]),
  );

  // First DifficultyID 0 SpellLevels row per spell id.
  const levelsBySpell = new Map<string, Row>();
  for (const r of iterRecords(loadCsvText(buildDir, "SpellLevels"))) {
    if (r.DifficultyID !== "0") continue;
    if (!levelsBySpell.has(r.SpellID as string)) levelsBySpell.set(r.SpellID as string, r);
  }

  // Identity: classes and specs come from the hand-maintained GSE table; names,
  // slugs and roles are read from DB2 at this build.
  const chrClassById = new Map(chrClasses.map((r) => [r.ID as string, r]));
  const chrSpecById = new Map(chrSpec.map((r) => [r.ID as string, r]));

  const classes: Generated["classes"] = {};
  for (const wowClass of CLASSES) {
    const row = chrClassById.get(String(wowClass.classId));
    if (!row) throw new Error(`ChrClasses has no row for classId ${wowClass.classId}`);
    const name = row.Name_lang as string;
    classes[String(wowClass.classId)] = { name, slug: slugify(name) };
  }

  const specs: Generated["specs"] = {};
  for (const spec of SPECS) {
    const row = chrSpecById.get(String(spec.specId));
    if (!row) throw new Error(`ChrSpecialization has no row for specId ${spec.specId}`);
    const classId = Number.parseInt(row.ClassID as string, 10);
    if (classId !== spec.classId) {
      throw new Error(
        `spec ${spec.specId}: DB2 ClassID ${classId} ≠ GSE class ${spec.classId} (src/specs.ts)`,
      );
    }
    const role = ROLE_LABELS[row.Role as string] ?? "unknown";
    specs[String(spec.specId)] = { classId, name: row.Name_lang as string, role };
  }

  // Spell union across all specs (recipe steps 1–8).
  const provenance = new Map<string, Provenance>();
  const skillLineByClass = new Map<number, string>();
  for (const wowClass of CLASSES) {
    const line = detectClassSkillLine(
      skillRaceClassInfo,
      skillLineById,
      wowClass.classId,
      wowClass.name,
    );
    skillLineByClass.set(wowClass.classId, line);
    log.push(`class ${wowClass.classId} (${wowClass.name}): SkillLine ${line}`);
  }

  const noteSpell = (
    spellId: string,
    level: number | null,
    key: "classId" | "specId",
    owner: number,
  ) => {
    const existing = provenance.get(spellId);
    if (!existing) {
      provenance.set(spellId, { level, [key]: owner });
      return;
    }
    // A class-baseline membership (whole class) supersedes a spec-only one.
    if (key === "classId" && existing.specId !== undefined && existing.classId === undefined) {
      provenance.set(spellId, { level: existing.level ?? level, classId: owner });
    }
  };

  // Class-baseline spells: every row on the class kit SkillLine (not filtered
  // by ClassMask — docs/DATA_SOURCES.md ambiguity: ClassMask is 0 on ~29% of a
  // class's own rows, including core levelling spells).
  const skillLines = new Map<string, number>();
  for (const [classId, line] of skillLineByClass) skillLines.set(line, classId);
  for (const r of skillLineAbility) {
    const classId = skillLines.get(r.SkillLine as string);
    if (classId === undefined) continue;
    const spellId = r.Spell as string;
    noteSpell(spellId, learnLevel(levelsBySpell, spellId), "classId", classId);
  }
  // Spec-specific spells.
  for (const r of specializationSpells) {
    const specId = Number.parseInt(r.SpecID as string, 10);
    if (!(String(specId) in specs)) continue;
    const spellId = r.SpellID as string;
    noteSpell(spellId, learnLevel(levelsBySpell, spellId), "specId", specId);
  }

  // Emit only named spells: an id with no SpellName row is an unnamed
  // placeholder (docs/DATA_SOURCES.md ambiguity note; ids 226178, 231018 have
  // no SpellName at all), not something the app resolves or shows. Dropping
  // them keeps spells/spell-levels/icons keyed to the same set.
  //
  // These are fresh plain-data records keyed by a spell id from CSV, not GSE
  // model merges, so they accumulate in Maps and convert with
  // `Object.fromEntries` at the end — an allowed pattern under ADR-0011 that
  // defines own properties and cannot pollute `Object.prototype` even if an id
  // were `__proto__`.
  const spellsByIdMap = new Map<string, { name: string }>();
  const spellLevelsByIdMap = new Map<string, Provenance>();
  const wantIcons = new Set<string>();
  let droppedUnnamed = 0;
  for (const [spellId, prov] of provenance) {
    const name = namesById.get(spellId);
    if (name === undefined || name === "") {
      droppedUnnamed++;
      continue;
    }
    spellsByIdMap.set(spellId, { name });
    spellLevelsByIdMap.set(spellId, prov);
    wantIcons.add(spellId);
  }

  // Icons: stream SpellMisc (large), keep the first DifficultyID 0 row per spell.
  const iconsByIdMap = new Map<string, { iconFileId: number }>();
  let passiveCount = 0;
  for (const r of iterRecords(loadCsvText(buildDir, "SpellMisc"))) {
    if (r.DifficultyID !== "0") continue;
    const spellId = r.SpellID as string;
    if (!wantIcons.has(spellId) || iconsByIdMap.has(spellId)) continue;
    const iconFileId = Number.parseInt(r.SpellIconFileDataID as string, 10);
    if (Number.isFinite(iconFileId) && iconFileId > 0) {
      iconsByIdMap.set(spellId, { iconFileId });
    }
    if ((Number.parseInt(r.Attributes_0 as string, 10) & PASSIVE_ATTRIBUTE) !== 0) passiveCount++;
  }

  log.push(
    `union: ${spellsByIdMap.size} named spells ` +
      `(${droppedUnnamed} unnamed placeholders dropped), ` +
      `${iconsByIdMap.size} with an icon, ${passiveCount} passive`,
  );

  return {
    classes,
    specs,
    spells: Object.fromEntries(spellsByIdMap),
    spellLevels: Object.fromEntries(spellLevelsByIdMap),
    icons: Object.fromEntries(iconsByIdMap),
    build: {
      gameVersion,
      wagoBuild,
      generatedAt: new Date().toISOString(),
      tables: [...TABLES].sort(),
    },
    log,
  };
}

/** Stable JSON: numeric-string keys emit in ascending order per the JS spec. */
function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", "utf8");
}

function writeGenerated(gen: Generated): string {
  const outDir = join(DATA_ROOT, gen.build.gameVersion);
  writeJson(join(outDir, "classes.json"), gen.classes);
  writeJson(join(outDir, "specs.json"), gen.specs);
  writeJson(join(outDir, "spells.json"), gen.spells);
  writeJson(join(outDir, "spell-levels.json"), gen.spellLevels);
  writeJson(join(outDir, "icons.json"), gen.icons);
  writeJson(join(outDir, "BUILD.json"), gen.build);
  return outDir;
}

// --------------------------------------------------------------------------
// Fetch
// --------------------------------------------------------------------------

async function latestBuild(): Promise<string> {
  const res = await fetch(WAGO_LATEST, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) throw new Error(`wago.tools /api/builds/wow/latest → HTTP ${res.status}`);
  const body = (await res.json()) as { version?: string };
  if (!body.version) throw new Error("wago.tools latest build response had no version");
  return body.version;
}

async function fetchTables(build: string): Promise<string> {
  const buildDir = join(CACHE_ROOT, build);
  mkdirSync(buildDir, { recursive: true });
  for (const table of TABLES) {
    const res = await fetch(WAGO_CSV(table, build), { headers: { "User-Agent": USER_AGENT } });
    if (!res.ok) throw new Error(`wago.tools ${table} → HTTP ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    writeFileSync(join(buildDir, `${table}.csv`), bytes);
    stderr.write(`fetched ${table} (${bytes.length} bytes)\n`);
  }
  return buildDir;
}

// --------------------------------------------------------------------------
// CLI
// --------------------------------------------------------------------------

function argValue(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

/** Newest build directory under .cache/, or undefined when it is empty. */
function newestCachedBuild(): string | undefined {
  if (!existsSync(CACHE_ROOT)) return undefined;
  const dirs = readdirSync(CACHE_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  return dirs.at(-1);
}

const USAGE = `usage:
  pnpm --filter wow-data fetch [--build <x.y.z.nnnnn>]     download DB2 CSVs into .cache/<build>/
  pnpm --filter wow-data generate [--build <x.y.z.nnnnn>] [--game-version <x.y.z>]
                                                            join the cache into data/<game_version>/`;

async function main(): Promise<void> {
  const [command, ...args] = argv.slice(2);

  if (command === "fetch") {
    const build = argValue(args, "--build") ?? (await latestBuild());
    const dir = await fetchTables(build);
    stdout.write(`wago.tools build ${build}\ncached in ${dir}\n`);
    return;
  }

  if (command === "generate") {
    const build = argValue(args, "--build") ?? newestCachedBuild();
    if (!build)
      throw new Error(`no cached build under ${CACHE_ROOT}; run fetch first or pass --build`);
    const gameVersion = argValue(args, "--game-version") ?? gameVersionOf(build);
    const gen = generate(join(CACHE_ROOT, build), build, gameVersion);
    const outDir = writeGenerated(gen);
    for (const line of gen.log) stderr.write(`${line}\n`);
    stdout.write(`wago.tools build ${build}\ngame_version ${gameVersion}\nwrote ${outDir}\n`);
    return;
  }

  stdout.write(`${USAGE}\n`);
  if (command !== undefined && command !== "help" && command !== "--help") exit(2);
}

if (argv[1] && import.meta.url === pathToFileURL(argv[1]).href) {
  main().catch((error: unknown) => {
    stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    exit(1);
  });
}
