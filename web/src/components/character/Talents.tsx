import { dash, type TalentsView } from "@/lib/character";

import { CopyButton } from "./CopyButton";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w) && !/^(of|the|and)$/i.test(w))
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

function SavedTrees({ folded, children }: { folded: boolean; children: React.ReactNode }) {
  if (!folded) return children;
  return (
    <details className="notes" data-testid="saved-trees">
      <summary>The trees as saved, with spell links</summary>
      {children}
    </details>
  );
}

/** `trees: "folded"` when the planner beside it already draws them. */
export function Talents({ view, trees = "open" }: { view: TalentsView; trees?: "open" | "folded" }) {
  return (
    <div className="talents" data-testid="talents">
      <div className="talent-top">
        <p>
          <strong className="gold">{dash(view.spent)}</strong>
          {view.pool !== null ? <span className="muted"> of {view.pool}</span> : null} points spent
          {view.trees.length ? (
            <span className="muted"> · {view.trees.map((t) => dash(t.spent)).join(" / ")}</span>
          ) : null}
        </p>
        {view.link ? (
          <a className="button button-ghost" href={view.link} target="_blank" rel="noopener noreferrer">
            Open in a talent planner
          </a>
        ) : null}
      </div>

      {view.trees.length === 0 ? (
        <p className="muted">
          The tree is not drawn: the companion read this character without the game&apos;s talent tables
          {view.missing.length ? ` (${view.missing.join(", ")} missing)` : ""}.
          {view.ranks ? (
            <>
              {" "}
              The ranks, tree by tree: <span className="mono">{view.ranks}</span>.
            </>
          ) : null}
        </p>
      ) : (
        <SavedTrees folded={trees === "folded"}>
        <div className="talent-trees">
          {view.trees.map((t) => (
            <figure key={t.label} className="talent-tree" data-testid="talent-tree">
              <figcaption>
                <span>{t.label} tree</span>
                <span className="talent-tree-spent">{dash(t.spent)}</span>
              </figcaption>
              <ol
                className="talent-grid"
                style={{
                  gridTemplateColumns: `repeat(${t.columns}, minmax(0, 1fr))`,
                  gridTemplateRows: `repeat(${t.rows}, auto)`,
                }}
              >
                {t.cells.map((c) => {
                  const state =
                    c.rank === null || c.rank === 0 ? "none" : c.maxRank !== null && c.rank >= c.maxRank ? "max" : "some";
                  const tip = `${c.name}: ${dash(c.rank)}/${dash(c.maxRank)}${c.requires.length ? ` · requires ${c.requires.join(", ")}` : ""}`;
                  return (
                    <li
                      key={c.id}
                      className={`talent talent-${state}`}
                      style={{ gridColumn: c.col, gridRow: c.row }}
                      title={tip}
                      aria-label={tip}
                    >
                      {c.spellId !== null ? (
                        <a href={`https://www.wowhead.com/forever/spell=${c.spellId}`} target="_blank" rel="noopener noreferrer" tabIndex={-1}>
                          <span className="talent-mark" aria-hidden="true">
                            {initials(c.name)}
                          </span>
                        </a>
                      ) : (
                        <span className="talent-mark" aria-hidden="true">
                          {initials(c.name)}
                        </span>
                      )}
                      <span className="talent-rank" aria-hidden="true">
                        {dash(c.rank)}/{dash(c.maxRank)}
                      </span>
                      <span className="talent-name" aria-hidden="true">
                        {c.name}
                      </span>
                      {c.requires.length ? <span className="talent-req" aria-hidden="true" /> : null}
                    </li>
                  );
                })}
              </ol>
            </figure>
          ))}
        </div>
        </SavedTrees>
      )}

      {view.loadout && view.loadoutShown ? (
        <div className="loadout">
          <p className="small muted">Loadout string, as the game exported it at the save</p>
          <div className="loadout-row">
            <code className="mono" data-testid="loadout">
              {view.loadoutShown}
            </code>
            <CopyButton text={view.loadout} testId="loadout-copy" />
          </div>
          {view.loadoutWords ? <p className="small muted">{view.loadoutWords}</p> : null}
        </div>
      ) : null}

      {view.remarks.length ? (
        <details className="notes">
          <summary>About these talents</summary>
          <ul>
            {view.remarks.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
