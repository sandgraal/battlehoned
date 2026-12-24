import { classStyle } from "@/components/character/Banner";
import { ItemIcon } from "@/components/character/ItemIcon";
import { PrintButton } from "@/components/character/PrintButton";
import { NotSynced } from "@/components/character/ReportPanel";
import { attempt, banner, dash, paperdoll, talentsView, timelineView, todayView } from "@/lib/character";
import type { CharacterResult } from "@/lib/characters";
import { formatDate } from "@/lib/format";
import { characterSpec } from "@/lib/keybinds";
import type { PageKind } from "@/lib/reports";

/** The printable book of the character, the look back at the foot of its timeline. */
export function CodexBook({ result }: { result: Extract<CharacterResult, { kind: "ok" }> }) {
  const { reports } = result;
  const unreadable = new Set<PageKind>(result.unreadable);
  function view<T>(kind: PageKind, map: () => T | null): T | null {
    const r = attempt(map);
    if (r.ok) return r.value;
    unreadable.add(kind);
    return null;
  }
  const gear = reports["char gear"]?.body ?? null;
  const talents = reports["talents char"]?.body ?? null;
  const history = reports["char history"]?.body ?? null;
  const b = view("char gear", () => (gear ? banner(gear) : null));
  const doll = view("char gear", () => (gear ? paperdoll(gear) : null));
  const today = view("char gear", () => (gear ? todayView(gear) : null));
  const tv = view("talents char", () => (talents ? talentsView(talents, b ? gear : null) : null));
  const tl = view("char history", () => (history ? timelineView(history) : null));
  const gearOk = !unreadable.has("char gear");
  // The qualified "<Realm folder>/<Character>" the CLI takes when two realms share a name.
  const spec = characterSpec(gear, talents, history) ?? b?.folder ?? null;
  const slots = doll && gearOk ? [...doll.left, ...doll.right, ...doll.bottom].sort((x, y) => x.slot - y.slot) : [];

  return (
    <div className="codex" data-testid="codex">
      <div className="codex-bar no-print">
        <PrintButton />
      </div>
      <article className="codex-book" style={classStyle(b?.classToken ?? null)}>
        <header className="codex-banner">
          <div className="codex-mark" aria-hidden="true">
            {b?.className?.[0] ?? "?"}
          </div>
          <div>
            <h2 className="codex-title">{b ? b.name : "Codex"}</h2>
            {b ? (
              <p className="codex-line">
                {b.line}
                {b.guild ? ` · <${b.guild}>` : ""}
                {b.region ? ` · ${b.region}` : ""}
              </p>
            ) : null}
          </div>
        </header>

        <section className="codex-part">
          <h3>Gear</h3>
          {!gearOk || !doll ? (
            <NotSynced kind="char gear" character={spec} unreadable={unreadable.has("char gear")} />
          ) : (
            <>
              <p className="codex-sub">Equipped item level {doll.itemLevel}</p>
              <table className="codex-table">
                <thead>
                  <tr>
                    <th scope="col">Slot</th>
                    <th scope="col">Item</th>
                    <th scope="col" className="num">
                      Item level
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {slots.map((s) => (
                    <tr key={s.slot}>
                      <td>{s.slotName}</td>
                      <td>
                        <span className="codex-item">
                          <ItemIcon icon={s.icon} quality={s.quality} size={22} empty={s.empty} />
                          <span className={s.empty ? "muted" : `q-${s.quality}`}>{s.empty ? "Empty" : s.name}</span>
                        </span>
                      </td>
                      <td className="num">{s.itemLevel ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </section>

        <section className="codex-part">
          <h3>Professions</h3>
          {!gearOk || !today ? (
            <NotSynced kind="char gear" character={spec} unreadable={unreadable.has("char gear")} />
          ) : today.professions.length === 0 ? (
            <p className="muted">{today.professionsAbsent ?? "None recorded."}</p>
          ) : (
            <ul className="codex-list">
              {today.professions.map((p, i) => (
                <li key={`${p.name}-${i}`}>
                  {p.name}: {dash(p.rank)} of {dash(p.max)}
                </li>
              ))}
            </ul>
          )}
          {today?.note ? (
            <>
              <h4>Note</h4>
              <blockquote className="codex-note">{today.note}</blockquote>
            </>
          ) : null}
        </section>

        <section className="codex-part">
          <h3>Talents</h3>
          {!tv ? (
            <NotSynced kind="talents char" character={spec} unreadable={unreadable.has("talents char")} />
          ) : (
            <>
              <p className="codex-sub">
                {tv.spent === null ? "Points spent: unknown" : `${tv.spent} points`}
                {tv.trees.length ? `: ${tv.trees.map((t) => `${t.label.toLowerCase()} ${dash(t.spent)}`).join(", ")}` : ""}
              </p>
              <ul className="codex-list codex-cols">
                {tv.trees.flatMap((t) =>
                  t.cells
                    .filter((c) => (c.rank ?? 0) > 0)
                    .map((c) => (
                      <li key={c.id}>
                        {c.name} <span className="muted">{dash(c.rank)}/{dash(c.maxRank)}</span>
                      </li>
                    )),
                )}
              </ul>
              {tv.loadoutShown ? <p className="mono codex-loadout">{tv.loadoutShown}</p> : null}
            </>
          )}
        </section>

        <section className="codex-part">
          <h3>Journal</h3>
          {!tl ? (
            <NotSynced kind="char history" character={spec} unreadable={unreadable.has("char history")} />
          ) : (
            <ol className="codex-journal">
              {tl.entries.map((e) => (
                <li key={e.savedAt}>
                  <p className="codex-when">
                    {formatDate(e.savedAt)} · level {e.level ?? "?"}, item level {e.itemLevel}
                  </p>
                  {e.changes.length ? (
                    <ul>
                      {e.changes.map((c, i) => (
                        <li key={`${c.kind}-${i}`}>{c.text}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">{e.first ? "The oldest save battlehoned has." : "No change."}</p>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>

        <p className="codex-foot">
          {b?.savedAt ? `As the game saved it on ${formatDate(b.savedAt)}. ` : ""}PvP records are not part of this page;
          they are on the Crew page.
        </p>
      </article>
    </div>
  );
}
