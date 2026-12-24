import Link from "next/link";

import {
  boundNotCast,
  killedBy,
  logCasts,
  oldRanks,
  learnedSpells,
  tooShortToTell,
  unboundSpells,
  type Death,
} from "@/lib/advice";
import { attempt } from "@/lib/character";
import { castWords } from "@/lib/keybinds";
import { getMatchBook } from "@/lib/matchbook";
import { plural } from "@/lib/format";
import type { BindsCoachReport, CharSpellsReport } from "@/lib/reports";

const SHOWN = 8;

/** What killed this character in its synced matches; nothing when none can be read. */
async function deaths(characterId: string): Promise<{ total: number; top: Death[] } | null> {
  try {
    const book = await getMatchBook(characterId);
    return book.kind === "ok" ? killedBy(Object.values(book.deaths).flat()) : null;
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
  const found = attempt(() => {
    const learned = learnedSpells(report);
    const casts = logCasts(coach);
    const short = casts ? tooShortToTell(coach, casts) : null;
    return {
      ranks: oldRanks(learned),
      unbound: unboundSpells(report, coach),
      casts,
      short,
      idle: casts && short === null ? boundNotCast(learned, casts) : [],
    };
  });
  if (!found.ok) return null;
  const { ranks, unbound, casts, short, idle } = found.value;
  const total = casts ? [...casts.values()].reduce((n, c) => n + c, 0) : 0;
  const killers = await deaths(characterId);
  const line = (s: (typeof unbound)[number]) => (
    <li key={s.name} data-testid="unbound-spell">
      {s.name}
      <span className="muted small">
        {" "}
        {s.casts
          ? `${castWords(s.casts).toLowerCase()} in the log`
          : s.onBar
            ? "on a bar, so you click it"
            : "not on a bar"}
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
      <h3>Bound but not used</h3>
      {!casts ? (
        <p className="muted small" data-testid="idle-unknown">
          There is no combat log of this character to tell which spells you use. Turn on /combatlog before you play.
          Match recaps do not carry your casts.
        </p>
      ) : short !== null ? (
        <p className="muted small" data-testid="idle-short">
          Your newest combat log is too short to tell: it has {plural(short, "cast")} of yours.
        </p>
      ) : idle.length ? (
        <>
          <ul data-testid="idle-spells">
            {idle.slice(0, SHOWN).map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          {idle.length > SHOWN ? (
            <details>
              <summary>{idle.length - SHOWN} more</summary>
              <ul>
                {idle.slice(SHOWN).map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </details>
          ) : null}
          <p className="muted small">
            On a key, macro or bar, and not cast in your newest combat log ({total} of your casts). A short log says
            little; match recaps do not carry your casts.
          </p>
        </>
      ) : (
        <p className="muted">Everything you have bound shows up in your newest combat log.</p>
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
            From your synced matches. A recap does not say which spells or items you still had ready when you died.{" "}
            <Link href={`/c/${characterId}/practice#killers`}>What to do about them</Link>
          </p>
        </>
      ) : null}
    </div>
  );
}
