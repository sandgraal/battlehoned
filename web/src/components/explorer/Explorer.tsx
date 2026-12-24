"use client";

import { useState } from "react";

import { Answer } from "@/components/explorer/Answer";
import { RequestState, OptInNote } from "@/components/requests/RequestState";
import { useReadRequest } from "@/components/requests/useReadRequest";
import { FlavorSelect } from "@/components/requests/FlavorSelect";
import { flavorChoice } from "@/lib/flavorchoice";
import { explainAnswer } from "@/lib/explainanswer";
import { treeRows } from "@/lib/exploretree";
import { formatBytes } from "@/lib/practice";
import { gamePathProblem } from "@/lib/requests";

/**
 * What an empty path lists (M31-15). The whole game version folder does not fit
 * in one answer, so the top is the settings folder, without each file's
 * description, which is most of an answer's size.
 */
export const DEFAULT_FOLDER = "WTF";

/** Said for an answer the computer held back as too big: what to ask instead. */
export const TOO_LARGE_WORDS =
  "That is too much to send in one answer. Ask for a folder further in, such as Interface/AddOns/ and one addon's folder name, or for one file, such as WTF/Config.wtf.";

/**
 * Ask your PC what is in a folder of the game, or what one path is (M27-24).
 * A request waits for `battlehoned sync`; the answer is private text.
 */
export function Explorer({ flavors = [] }: { flavors?: readonly string[] }) {
  const { progress, ask, retry } = useReadRequest();
  const [path, setPath] = useState("");
  const [flavor, setFlavor] = useState("");
  const chosen = flavorChoice(flavors, flavor);
  const [problem, setProblem] = useState<string | null>(null);
  const clean = path.trim().replace(/\/+$/, "");

  function go(kind: "tree" | "explain") {
    if (kind === "explain" && clean === "") { setProblem("Give a path to explain."); return; }
    const bad = clean === "" ? null : gamePathProblem(clean);
    if (bad) { setProblem(bad); return; }
    setProblem(null);
    if (kind === "tree") {
      const top = clean === "";
      void ask({ command: "tree", args: { flavor: chosen, path: top ? DEFAULT_FOLDER : clean, explain: !top } });
    }
    else void ask({ command: "explain", args: { flavor: chosen, path: clean } });
  }

  const busy = progress.phase === "sending" || progress.phase === "waiting";
  const result = progress.phase === "done" && progress.view.status === "answered" ? progress.view.result : null;
  const tree = result ? treeRows(result) : null;
  const answer = result ? explainAnswer(result) : null;
  const tooLarge = progress.phase === "done" && progress.view.status === "refused" && progress.view.reason === "too_large";
  const described = tree?.rows.some((r) => r.what !== null) ?? false;

  return (
    <div data-testid="explorer">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go("tree");
        }}
      >
        <FlavorSelect flavors={flavors} value={flavor} onChange={setFlavor} id="explorer-flavor" />{" "}
        <label htmlFor="explorer-path">Path in the game version folder (leave empty for your settings folder, {DEFAULT_FOLDER})</label>
        <input
          id="explorer-path"
          data-testid="explorer-path"
          value={path}
          maxLength={512}
          autoComplete="off"
          spellCheck={false}
          placeholder="Interface/AddOns"
          onChange={(e) => { setPath(e.target.value); }}
        />{" "}
        <button type="submit" className="button" data-testid="explorer-list" disabled={busy}>
          List
        </button>{" "}
        <button type="button" className="button button-ghost" data-testid="explorer-explain" disabled={busy} onClick={() => { go("explain"); }}>
          Explain this path
        </button>
      </form>
      {problem ? (
        <p role="alert" data-testid="explorer-problem">
          {problem}
        </p>
      ) : null}
      <OptInNote />
      {tree ? (
        <table data-testid="explorer-tree">
          <thead>
            <tr>
              <th>Name</th>
              <th>Size</th>
              <th>Can it be edited?</th>
              {described ? <th>What it is</th> : null}
            </tr>
          </thead>
          <tbody>
            {tree.rows.map((r, i) => (
              <tr key={i}>
                <td style={{ overflowWrap: "anywhere" }}>{r.kind === "folder" ? `${r.path}/` : r.path}</td>
                <td>{r.size === null ? "" : formatBytes(r.size)}</td>
                <td>{r.kind === "folder" ? "" : (r.verdict ?? "")}</td>
                {described ? <td>{r.what ?? ""}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      ) : answer && result ? (
        <Answer answer={answer} result={result} />
      ) : tooLarge ? (
        <p role="alert" data-testid="request-refused">
          {TOO_LARGE_WORDS}
        </p>
      ) : (
        <RequestState progress={progress} retry={retry} />
      )}
      {tree?.truncated ? <p className="small muted">Your computer cut the list short.</p> : null}
      {tree && tree.total > tree.rows.length ? (
        <p className="small muted">Showing {tree.rows.length} of {tree.total} entries. Ask for a folder further in to see the rest.</p>
      ) : null}
    </div>
  );
}
