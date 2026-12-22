"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";

import { visible } from "@/lib/safetext";

import { factsOf, MAX_MODEL_BYTES, models, picked, type Facts, type Model } from "./files";
import styles from "./model3d.module.css";
import type { Shown } from "./viewer";

type Viewer = typeof import("./viewer");
let library: Promise<Viewer> | null = null;

/** The 3D library, fetched once. A failed fetch is forgotten, so the next pick tries again. */
function viewerLibrary(): Promise<Viewer> {
  library ??= import("./viewer").catch((error: unknown) => {
    library = null;
    throw error;
  });
  return library;
}

type State =
  | { kind: "empty" }
  | { kind: "loading" }
  | { kind: "shown"; texturesFailed: number; facts: Facts | null }
  | { kind: "failed"; why: string };

/**
 * The player opens the files `battlehoned char model` wrote and sees their
 * character. Everything happens in this browser: the files are not uploaded,
 * stored or sent.
 */
export function ModelViewer({ art = null }: { art?: string | null }) {
  const [found, setFound] = useState<Model[]>([]);
  const [chosen, setChosen] = useState<Model | null>(null);
  const [state, setState] = useState<State>({ kind: "empty" });
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  // The library is large, and most visits never open a model: it is fetched
  // once the page has loaded, so that picking a file asks the site
  // for nothing (M28-03).
  useEffect(() => {
    let wanted = true;
    let timer: number | null = null;
    const fetchIt = () => {
      viewerLibrary().then(
        () => {
          if (wanted) setReady(true);
        },
        () => undefined,
      );
    };
    // A moment after the load, so it never competes with the page itself.
    const later = () => {
      timer = window.setTimeout(fetchIt, 200);
    };
    if (document.readyState === "complete") later();
    else window.addEventListener("load", later, { once: true });
    return () => {
      wanted = false;
      window.removeEventListener("load", later);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    const next = models(picked(files));
    // So the same folder can be picked again after `char model` is re-run.
    event.target.value = "";
    setFound(next);
    setChosen(next[0] ?? null);
    setState(
      next.length > 0
        ? { kind: "loading" }
        : { kind: "failed", why: "There is no .glb file in what you picked. Pick the folder char model wrote to." },
    );
  }

  useEffect(() => {
    const target = box.current;
    if (!chosen || !target) return;
    const run = { wanted: true };
    let shown: Shown | null = null;
    void (async () => {
      if (chosen.glb.size > MAX_MODEL_BYTES) {
        setState({ kind: "failed", why: "This file is larger than any model battlehoned writes, so it is not opened." });
        return;
      }
      const facts = await factsOf(chosen);
      const { show } = await viewerLibrary();
      const result = await show(target, chosen, () => run.wanted);
      if (!run.wanted) {
        if (result.ok) result.dispose();
        return;
      }
      shown = result;
      setState(
        result.ok
          ? { kind: "shown", texturesFailed: result.texturesFailed, facts }
          : { kind: "failed", why: result.why },
      );
    })().catch(() => {
      if (run.wanted) setState({ kind: "failed", why: "The 3D view could not be drawn." });
    });
    return () => {
      run.wanted = false;
      if (shown?.ok) shown.dispose();
    };
  }, [chosen]);

  return (
    <div className={styles.viewer} data-testid="model-viewer" data-library={ready ? "ready" : "waiting"}>
      {state.kind === "loading" ? (
        <p role="status" className="muted">
          Drawing…
        </p>
      ) : null}
      {state.kind === "failed" ? (
        <p role="alert" className={styles.failed} data-testid="model-error">
          {visible(state.why)}
        </p>
      ) : null}

      <div
        ref={box}
        className={styles.stage}
        data-testid="model-stage"
        data-state={state.kind}
        hidden={state.kind === "empty" || state.kind === "failed"}
        role="img"
        aria-label={
          chosen ? `3D model of ${visible(chosen.name)}: drag to turn it, scroll or pinch to zoom` : "3D model"
        }
      />

      {state.kind === "shown" ? (
        <div data-testid="model-facts">
          <p className="muted small">Drag to turn it, scroll or pinch to zoom.</p>
          {state.texturesFailed > 0 ? (
            <p className={styles.failed} data-testid="model-textures-failed">
              Some pictures in this model could not be read, so parts of it are drawn without them.
            </p>
          ) : null}
          {state.facts?.caveat ? <p>{visible(state.facts.caveat)}</p> : null}
          {state.facts?.lines.map((line) => (
            <p key={line} className="muted small">
              {visible(line)}
            </p>
          ))}
        </div>
      ) : null}
      {found.length > 1 && chosen ? (
        <label className={styles.which}>
          Character{" "}
          <select
            data-testid="model-choice"
            value={chosen.key}
            onChange={(event) => {
              const next = found.find((m) => m.key === event.target.value) ?? null;
              // The effect only runs for another model, so "loading" would never end.
              if (next === chosen) return;
              setState({ kind: "loading" });
              setChosen(next);
            }}
          >
            {found.map((m) => (
              <option key={m.key} value={m.key}>
                {visible(m.key.replace(/^\//, "").replace(/\.glb$/i, "").split("/").slice(-2).join("/"))}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {state.kind === "empty" || state.kind === "failed" ? (
        <div className={styles.placeholder} data-testid="model-placeholder">
          {art ? (
            // eslint-disable-next-line @next/next/no-img-element -- the site's own class picture
            <img src={art} alt="" />
          ) : null}
          <p>Your character in 3D</p>
        </div>
      ) : null}
      <div className={styles.picks}>
        <label className={`button ${styles.pick}`}>
          <span>Choose your model folder</span>
          {/* React has no typed prop for a folder pick. */}
          <input type="file" className={styles.hidden} data-testid="pick-folder" onChange={pick} {...{ webkitdirectory: "" }} />
        </label>
        <label className={styles.files}>
          <span>or pick the files (.glb, .png, .json)</span>
          <input type="file" className={styles.hidden} data-testid="pick-files" multiple accept=".glb,.png,.json" onChange={pick} />
        </label>
      </div>
      <p className="muted small">Your files stay in this browser. Nothing is uploaded, stored or sent.</p>
    </div>
  );
}
