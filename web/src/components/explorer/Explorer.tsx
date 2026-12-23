"use client";

import { useState } from "react";

import { RequestState, OptInNote } from "@/components/requests/RequestState";
import { useReadRequest } from "@/components/requests/useReadRequest";
import { FlavorSelect } from "@/components/requests/FlavorSelect";
import { flavorChoice } from "@/lib/flavorchoice";
import { treeRows } from "@/lib/exploretree";
import { gamePathProblem } from "@/lib/requests";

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
    if (kind === "tree") void ask({ command: "tree", args: { flavor: chosen, path: clean === "" ? null : clean, explain: true } });
    else void ask({ command: "explain", args: { flavor: chosen, path: clean } });
  }

  const busy = progress.phase === "sending" || progress.phase === "waiting";
  const tree = progress.phase === "done" && progress.view.status === "answered" ? treeRows(progress.view.result) : null;

  return (
    <div data-testid="explorer">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go("tree");
        }}
      >
        <FlavorSelect flavors={flavors} value={flavor} onChange={setFlavor} id="explorer-flavor" />{" "}
        <label htmlFor="explorer-path">Path in the game version folder (leave empty for the top)</label>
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
              <th>Path</th>
              <th>Kind</th>
              <th>Size</th>
              <th>Edit safety</th>
              <th>What it is</th>
            </tr>
          </thead>
          <tbody>
            {tree.rows.map((r, i) => (
              <tr key={i}>
                <td>{r.path}</td>
                <td>{r.kind}</td>
                <td>{r.size === null ? "" : r.size.toLocaleString("en-US")}</td>
                <td>{r.verdict ?? ""}</td>
                <td>{r.what ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <RequestState progress={progress} retry={retry} />
      )}
      {tree && tree.total > tree.rows.length ? (
        <p className="small muted">Showing {tree.rows.length} of {tree.total} entries. Ask for a deeper path to narrow it.</p>
      ) : null}
    </div>
  );
}
