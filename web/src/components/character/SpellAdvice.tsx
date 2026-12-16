import Link from "next/link";

import { killedBy, oldRanks, learnedSpells, unboundSpells, type Death } from "@/lib/advice";
import { attempt } from "@/lib/character";
import { dataSource } from "@/lib/data";
import type { BindsCoachReport, CharSpellsReport } from "@/lib/reports";

const SHOWN = 8;

/** What killed this character in its synced matches; nothing when none can be read. */
async function deaths(characterId: string): Promise<{ total: number; top: Death[] } | null> {
  try {
    const history = await dataSource().getHistory(characterId);
    return history.kind === "ok" ? killedBy(history.history.matches) : null;
  } catch {
    return null;
  }
}

/** The spells worth a look (M28-07): old ranks on bars, spells with no key, and what killed you. */
export async function SpellAdvice({
  report,
  coach,
  characterId,
}: {
  report: CharSpellsReport;
  coach: BindsCoachReport | null;
  characterId: string;
}) {
  const found = attempt(() => ({ ranks: oldRanks(learnedSpells(report)), unbound: unboundSpells(report, coach) }));
  if (!found.ok) return null;
  const { ranks, unbound } = found.value;
  const killers = await deaths(characterId);
  const line = (s: (typeof unbound)[number]) => (
    <li key={s.name} data-testid="unbound-spell">
      {s.name}
      <span className="muted small">
        {" "}
        {s.casts ? `you cast it ${s.casts} times in the log` : s.onBar ? "on a bar, so you click it" : "not on a bar"}
      </span>
    </li>
  );
  return (
    <div data-testid="spell-advice">
      {ranks.length ? (
        <>
          <h3>Old ranks on your keys or bars</h3>
          <ul data-testid="old-ranks">
            {ranks.map((r) => (
              <li key={`${r.name}-${r.rank}-${r.where}`}>
                {r.name} rank {r.rank} is {r.where}; you know rank {r.highest}.
              </li>
            ))}
          </ul>
          <p className="muted small">Leave it if you use the low rank on purpose.</p>
        </>
      ) : null}
      <h3>Spells with no key</h3>
      {unbound.length ? (
        <>
          <ul>{unbound.slice(0, SHOWN).map(line)}</ul>
          {unbound.length > SHOWN ? (
            <details>
              <summary>{unbound.length - SHOWN} more</summary>
              <ul>{unbound.slice(SHOWN).map(line)}</ul>
            </details>
          ) : null}
          <p className="small">
            <Link href={`/c/${characterId}/keybinds`}>Give them keys on the Keybinds page</Link>
          </p>
        </>
      ) : (
        <p className="muted">None found.</p>
      )}
      {killers?.total ? (
        <>
          <h3>What killed you</h3>
          <ul data-testid="killed-by">
            {killers.top.map((d) => (
              <li key={d.ability}>
                {d.ability}: {d.count} of {killers.total} deaths
              </li>
            ))}
          </ul>
          <p className="muted small">
            From your synced matches. A recap does not say which spells or items you still had ready when you died.
          </p>
        </>
      ) : null}
    </div>
  );
}
