import type { DeathView, DeathsView } from "@/lib/death-review";

function spellWords(names: { name: string; casts: number }[]): string {
  return names.map((s) => (s.casts > 1 ? `${s.name} ×${s.casts}` : s.name)).join(", ");
}

function OneDeath({ d }: { d: DeathView }) {
  return (
    <li className="death" data-testid="death">
      <p>
        <strong>
          {d.day} {d.clock}
        </strong>
        , after a {Math.round(d.fightSeconds)} s fight:{" "}
        {d.killedBy ? <>last hit by {d.killedBy}.</> : <>the log shows no hit on you just before.</>}
      </p>
      {d.advice.length ? (
        <ul className="death-advice" data-testid="death-advice">
          {d.advice.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      ) : null}
      <details>
        <summary>What you did in that fight</summary>
        <dl className="death-facts">
          <dt>Cast</dt>
          <dd data-testid="death-cast">{d.cast.length ? spellWords(d.cast) : "nothing"}</dd>
          {d.tried.length ? (
            <>
              <dt>Tried, did not go off</dt>
              <dd data-testid="death-tried">
                {d.tried.map((s) => (s.reasons.length ? `${s.name} (${s.reasons.join("; ")})` : s.name)).join(", ")}
              </dd>
            </>
          ) : null}
          {d.debuffs.length ? (
            <>
              <dt>Put on you</dt>
              <dd>{d.debuffs.join(", ")}</dd>
            </>
          ) : null}
          <dt>On your bars, not cast or tried</dt>
          <dd data-testid="death-unused">
            {d.notUsed === null
              ? d.notUsedWhy === "too-many"
                ? "not known: this fight had more spells than the report keeps"
                : "not known: sync your spells (battlehoned char spells) to see them"
              : d.notUsed.length
                ? d.notUsed.join(", ")
                : "none: you cast or tried every spell on your bars"}
          </dd>
        </dl>
      </details>
    </li>
  );
}

/**
 * Your deaths in the newest combat log (M28-14), newest first: what hit
 * last, advice, and behind a click what you cast, tried and left unused.
 */
export function Deaths({ view }: { view: DeathsView }) {
  if (!view.deaths.length) {
    return (
      <p className="muted" data-testid="deaths-none">
        No deaths of yours in the newest combat log.
      </p>
    );
  }
  return (
    <div data-testid="deaths">
      <ol className="deaths-list">
        {view.deaths.map((d) => (
          <OneDeath key={d.index} d={d} />
        ))}
      </ol>
      {view.older ? (
        <p className="muted small">
          {view.older} older {view.older === 1 ? "death is" : "deaths are"} not listed.
        </p>
      ) : null}
      <p className="muted small">
        &quot;Not cast or tried&quot; means the log shows no cast of it, and no failed try, in that fight. The log does not say whether a spell was
        ready, in range or affordable, and your bars are as last synced. An item&apos;s use shows as its effect&apos;s
        spell, so unused items cannot be told apart.
      </p>
    </div>
  );
}
