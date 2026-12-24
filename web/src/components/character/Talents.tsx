import { dash, type TalentsView } from "@/lib/character";

import { TalentGlyph } from "@/components/talents/TalentGlyph";

import { LocalCommand } from "@/components/ui/LocalCommand";
import { InTerminal } from "@/components/ui/InTerminal";

import { CopyButton } from "./CopyButton";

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
export function Talents({
  view,
  trees = "open",
  fetchWords,
}: {
  view: TalentsView;
  trees?: "open" | "folded";
  /** The command that downloads the talent tables for this character. */
  fetchWords: readonly string[];
}) {
  return (
    <div className="talents" data-testid="talents">
      <div className="talent-top">
        {view.spent === null ? (
          <p data-testid="talents-unknown">
            <strong className="gold">Points spent: unknown</strong>
          </p>
        ) : (
          <p>
            <strong className="gold">{view.spent}</strong>
            {view.pool !== null ? <span className="muted"> of {view.pool}</span> : null} points spent
            {view.trees.length ? (
              <span className="muted"> · {view.trees.map((t) => dash(t.spent)).join(" / ")}</span>
            ) : null}
          </p>
        )}
        {view.link ? (
          <a className="button button-ghost" href={view.link} target="_blank" rel="noopener noreferrer">
            Open in a talent planner
          </a>
        ) : null}
      </div>

      {view.trees.length === 0 ? (
        <div data-testid="talents-no-tree">
          <p>
            Your computer read this character before it had the game&apos;s talent data. Download it there once, and the
            tree and your points show after the next sync.
          </p>
          {view.ranks ? (
            <p className="muted">
              Points tree by tree, as the game saved them: <span className="mono">{view.ranks}</span>
            </p>
          ) : null}
          <InTerminal>
            <LocalCommand words={fetchWords} label="Download the talent data" />
          </InTerminal>
          {view.missing.length ? (
            <details className="explain">
              <summary>How this works</summary>
              <p className="small muted">
                The talent data is a set of game tables. Missing on your computer: {view.missing.join(", ")}.
              </p>
            </details>
          ) : null}
        </div>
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
<TalentGlyph name={c.name} />
</span>
                        </a>
                      ) : (
                        <span className="talent-mark" aria-hidden="true">
<TalentGlyph name={c.name} />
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
