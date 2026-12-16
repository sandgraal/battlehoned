"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  ACCEPTED,
  ERROR_WORDS,
  FACTIONS,
  LEVELS,
  MAX_BYTES,
  SLOTS,
  wordsFor,
  type Level,
  type Picture,
  type Pin,
  type Slot,
} from "./model";

const SLOT_NAMES: Record<Slot, string> = {
  background: "Background",
  hero: "Hero",
  logo: "Logo",
  crest: "Crest",
  class_icon: "Class icon",
  spec_icon: "Spec icon",
};
const LEVEL_NAMES: Record<Level, string> = { full: "Full", install: "Install", off: "Off" };

/** Where a pin goes: this character, or a faction. */
function targetBody(where: string, characterId: string): Record<string, string> {
  return where === "character" ? { characterId } : { faction: where };
}

async function post(url: string, body: BodyInit, type: string): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": type }, body });
  let data: Record<string, unknown> = {};
  try {
    data = (await r.json()) as Record<string, unknown>;
  } catch {
    data = { error: "unavailable" };
  }
  return { ok: r.ok, data };
}

/**
 * Your own pictures on this character's page (M27-06): upload (the site
 * re-encodes it and strips the metadata), see the result, pick a slot and a
 * level, pin, unpin and remove. Only the owner's page renders this.
 */
export function ArtManager({
  characterId,
  pictures,
  pins,
}: {
  characterId: string;
  pictures: Picture[];
  pins: Pin[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Pictures uploaded in this visit; the server list takes over once the page refreshes.
  const [added, setAdded] = useState<Picture[]>([]);
  const [chosen, setChosen] = useState<string>("");
  const [slot, setSlot] = useState<Slot>("background");
  const [level, setLevel] = useState<Level>("full");
  const [where, setWhere] = useState<string>("character");

  const listed = new Set(pictures.map((p) => p.id));
  const shown = [...added.filter((p) => !listed.has(p.id)).reverse(), ...pictures];
  const fresh = added.at(-1) ?? null;
  // A chosen picture that is no longer listed (removed, or gone from the refreshed list) is dropped.
  const pick = shown.some((p) => p.id === chosen) ? chosen : (shown[0]?.id ?? "");

  async function run(url: string, body: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setProblem(null);
    try {
      const r = await post(url, JSON.stringify(body), "application/json");
      if (!r.ok) {
        // A pin or removal may have half-happened (the old pin deleted first): show what is there now.
        setProblem(`${wordsFor(r.data.error)} Your earlier pin may have been removed; the list shows what is saved.`);
        router.refresh();
        return false;
      }
      router.refresh();
      return true;
    } catch {
      setProblem(ERROR_WORDS.unavailable);
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** Remove a picture; only a successful removal forgets it here (a failed one keeps the state). */
  async function remove(id: string) {
    if (!(await run("/api/art/remove", { picture: id }))) return;
    setAdded((a) => a.filter((p) => p.id !== id));
    setChosen((c) => (c === id ? "" : c));
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    if (!(ACCEPTED as readonly string[]).includes(file.type)) { setProblem(ERROR_WORDS["not-image"]); return; }
    if (file.size > MAX_BYTES) { setProblem(ERROR_WORDS["too-large"]); return; }
    setBusy(true);
    setProblem(null);
    try {
      const r = await post("/api/art", file, file.type);
      if (!r.ok) { setProblem(wordsFor(r.data.error)); return; }
      const p = r.data.picture as Picture | undefined;
      if (p && typeof p.id === "string") {
        setAdded((a) => [...a.filter((x) => x.id !== p.id), p]);
        setChosen(p.id);
      }
      router.refresh();
    } catch {
      setProblem(ERROR_WORDS.unavailable);
    } finally {
      setBusy(false);
    }
  }

  const mine = pins.filter((p) => p.characterId === characterId || p.faction !== null);

  return (
    <section className="panel art-manager" id="art" data-testid="art-manager" aria-labelledby="art-title">
      <details className="art-disclosure">
        <summary data-testid="art-toggle">
          <h2 id="art-title" className="panel-title">
            Your pictures
          </h2>
        </summary>
      <p className="muted small" data-testid="art-note">
        Only you see these. The site re-encodes each picture and removes its camera and location data. PNG, JPEG or WebP,
        up to 3 MiB.
      </p>
      <p className="muted small" data-testid="art-shows">
        Today the site shows one thing: the Background picture pinned to this character, as the banner of this page (the
        class colour shows without one). The other slots and the Alliance and Horde pins are saved for the app and the
        companion, and for the site later.
      </p>

      <label className="art-upload">
        <span>Upload a picture</span>
        <input
          type="file"
          accept={ACCEPTED.join(",")}
          disabled={busy}
          data-testid="art-file"
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>

      {problem ? (
        <p role="alert" className="art-problem" data-testid="art-problem">
          {problem}
        </p>
      ) : null}

      {fresh ? (
        <figure className="art-preview" data-testid="art-preview">
          {/* eslint-disable-next-line @next/next/no-img-element -- a signed storage URL, not a static asset */}
          <img src={fresh.url} alt="Your new picture, as the site stored it" width={240} />
          <figcaption className="small muted">As stored: re-encoded, with no metadata.</figcaption>
        </figure>
      ) : null}

      {shown.length === 0 ? (
        <p className="muted" data-testid="art-empty">
          No pictures yet.
        </p>
      ) : (
        <>
          <ul className="art-list" data-testid="art-list">
            {shown.map((p) => (
              <li key={p.id} data-testid="art-item">
                <label>
                  <input type="radio" name="art-pick" checked={pick === p.id} onChange={() => { setChosen(p.id); }} />
                  {/* eslint-disable-next-line @next/next/no-img-element -- a signed storage URL */}
                  <img src={p.url} alt="One of your pictures" width={96} />
                </label>
                <button
                  type="button"
                  disabled={busy}
                  data-testid="art-remove"
                  onClick={() => void remove(p.id)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>

          <div className="art-pin" data-testid="art-pin-form">
            <label>
              Slot{" "}
              <select value={slot} onChange={(e) => { setSlot(e.target.value as Slot); }} data-testid="art-slot">
                {SLOTS.map((s) => (
                  <option key={s} value={s}>
                    {SLOT_NAMES[s]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              For{" "}
              <select value={where} onChange={(e) => { setWhere(e.target.value); }} data-testid="art-where">
                <option value="character">This character</option>
                {FACTIONS.map((f) => (
                  <option key={f} value={f}>
                    {f === "alliance" ? "Alliance" : "Horde"}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Level{" "}
              <select value={level} onChange={(e) => { setLevel(e.target.value as Level); }} data-testid="art-level">
                {LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {LEVEL_NAMES[l]}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={busy || !pick}
              data-testid="art-pin"
              onClick={() => void run("/api/art/pin", { picture: pick, slot, level, ...targetBody(where, characterId) })}
            >
              Pin
            </button>
          </div>
        </>
      )}

      {mine.length > 0 ? (
        <ul className="art-pins" data-testid="art-pins">
          {mine.map((p) => (
            <li key={`${p.characterId ?? p.faction}-${p.slot}`} data-testid="art-pin-row">
              {SLOT_NAMES[p.slot]} for {p.characterId ? "this character" : p.faction}, {LEVEL_NAMES[p.level]}{" "}
              <button
                type="button"
                disabled={busy}
                data-testid="art-unpin"
                onClick={() =>
                  void run("/api/art/unpin", {
                    slot: p.slot,
                    ...(p.characterId ? { characterId: p.characterId } : { faction: p.faction }),
                  })
                }
              >
                Unpin
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      </details>
    </section>
  );
}
