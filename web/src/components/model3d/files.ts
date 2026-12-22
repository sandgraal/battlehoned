/**
 * What the player picked, and whether it is what `battlehoned char model` writes
 * (M27-08): `<character>.glb`, the pictures `<character>.<part>.png` beside
 * it, and `<character>.json`, the facts about it. Plain functions over the
 * picked files; nothing here sends or keeps a byte.
 */

/** The largest model read, the local tool's own cap. */
export const MAX_MODEL_BYTES = 256 * 1024 * 1024;
/** The largest facts file read; `char model`'s is under a kilobyte. */
const MAX_FACTS_BYTES = 64 * 1024;

/** A picked file, and the folder it came from within a picked folder ("" for loose files). */
export interface Picked {
  folder: string;
  file: File;
}

export interface Model {
  /** Unique among the picked files. */
  key: string;
  /** The character: the `.glb`'s name without its ending. */
  name: string;
  glb: File;
  /** The PNGs in the model's folder, by file name: what a model's own references resolve to. */
  pngs: ReadonlyMap<string, File>;
  facts: File | null;
}

/** The picked files with their folders: `webkitRelativePath` for a folder pick. */
export function picked(files: ArrayLike<File>): Picked[] {
  return Array.from(files, (file) => {
    const path = file.webkitRelativePath || file.name;
    return { folder: path.slice(0, Math.max(path.lastIndexOf("/"), 0)), file };
  });
}

/** Every model among the picked files, the newest first. */
export function models(files: readonly Picked[]): Model[] {
  const out: Model[] = [];
  for (const { folder, file } of files) {
    if (!file.name.toLowerCase().endsWith(".glb")) continue;
    const name = file.name.slice(0, -".glb".length);
    const beside = files.filter((f) => f.folder === folder).map((f) => f.file);
    out.push({
      key: `${folder}/${file.name}`,
      name,
      glb: file,
      pngs: new Map(beside.filter((f) => f.name.toLowerCase().endsWith(".png")).map((f) => [f.name, f])),
      facts: beside.find((f) => f.name === `${name}.json`) ?? null,
    });
  }
  return out.sort((a, b) => b.glb.lastModified - a.glb.lastModified || a.key.localeCompare(b.key));
}

/** The file name a reference inside a model ends in. */
export function baseName(uri: string): string {
  const last = uri.slice(uri.lastIndexOf("/") + 1);
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

export type GlbCheck = { ok: true } | { ok: false; why: string };

function no(why: string): GlbCheck {
  return { ok: false, why };
}

/**
 * Whether the bytes are a whole glTF 2.0 binary file whose every outside
 * reference is one of the picked pictures. A reference to anything else is
 * refused here, before the 3D library could ask for it.
 */
export function checkGlb(bytes: ArrayBuffer, pngs: ReadonlyMap<string, unknown>): GlbCheck {
  const view = new DataView(bytes);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) {
    return no("This is not a .glb model file.");
  }
  if (view.getUint32(4, true) !== 2) return no("This .glb is not glTF version 2, which is what battlehoned writes.");
  const total = view.getUint32(8, true);
  if (total !== bytes.byteLength) {
    return no(
      `This file is incomplete or damaged: it says it is ${total.toLocaleString("en")} bytes and it is ${bytes.byteLength.toLocaleString("en")}.`,
    );
  }
  const length = view.getUint32(12, true);
  if (view.getUint32(16, true) !== 0x4e4f534a || 20 + length > bytes.byteLength) {
    return no("This file is damaged: the description of the model is not where it should be.");
  }
  let document: unknown;
  try {
    document = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes, 20, length)));
  } catch {
    return no("This file is damaged: the description of the model cannot be read.");
  }
  const missing: string[] = [];
  const doc = (typeof document === "object" && document !== null ? document : {}) as Record<string, unknown>;
  for (const list of [doc.buffers, doc.images]) {
    for (const entry of Array.isArray(list) ? (list as unknown[]) : []) {
      const uri = (entry as { uri?: unknown } | null)?.uri;
      if (typeof uri !== "string" || uri.startsWith("data:")) continue;
      // Only a plain relative name passes. The browser's URL parser reads a
      // backslash as a slash, drops tabs and newlines and trims spaces, and a
      // colon makes a scheme, so any of those can name another host.
      if (uri.startsWith("/") || /[\\:\s\p{Cc}]/u.test(uri)) {
        return no("This model points at an address outside your files. It is not opened, and nothing is requested.");
      }
      if (!pngs.has(baseName(uri))) missing.push(baseName(uri));
    }
  }
  if (missing.length > 0) {
    return no(`This model needs files that were not picked: ${[...new Set(missing)].join(", ")}. Pick the whole folder.`);
  }
  return { ok: true };
}

/** What the facts file says of a model, in the words the local tool shows. */
export interface Facts {
  caveat: string | null;
  lines: string[];
}

/** The facts file's text read, or null when it is not one. */
export function readFacts(text: string): Facts | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const f = parsed as Record<string, unknown>;
  if (f.schema_version !== 1) return null;
  const said = (value: unknown): string => (typeof value === "string" ? value : "");
  let caveat = said(f.stand_in);
  if (!caveat && f.gear_drawn === true && typeof f.gear_saved_ns === "number") {
    const when = new Date(f.gear_saved_ns / 1e6);
    if (!Number.isNaN(when.getTime())) caveat = `Gear as of the last logout or /reload (${when.toLocaleString()}).`;
  } else if (!caveat && f.gear_drawn === false && said(f.gear_why)) {
    caveat = `No gear drawn: ${said(f.gear_why)}.`;
  }
  return { caveat: caveat || null, lines: [said(f.likeness), said(f.rest_pose), said(f.sheathed)].filter(Boolean) };
}

export async function factsOf(model: Model): Promise<Facts | null> {
  if (!model.facts || model.facts.size > MAX_FACTS_BYTES) return null;
  try {
    return readFacts(await model.facts.text());
  } catch {
    return null;
  }
}
