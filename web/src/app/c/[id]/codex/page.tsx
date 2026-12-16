import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { classStyle } from "@/components/character/Banner";
import { ItemIcon } from "@/components/character/ItemIcon";
import { PrintButton } from "@/components/character/PrintButton";
import { NotSynced } from "@/components/character/ReportPanel";
import { SignedOut } from "@/components/character/SignedOut";
import { attempt, banner, dash, paperdoll, talentsView, timelineView, todayView } from "@/lib/character";
import { getCharacter } from "@/lib/characters";
import { formatDate } from "@/lib/format";
import { characterSpec } from "@/lib/keybinds";
import type { PageKind } from "@/lib/reports";

import "../../character.css";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const result = await getCharacter(id);
  const gear = result.kind === "ok" ? result.reports["char gear"]?.body : undefined;
  const b = gear ? attempt(() => banner(gear)) : null;
  return { title: b?.ok ? `Codex: ${b.value.name}` : "Codex" };
}

/** A printable book of the character, as the local tab's "Open the codex". */
export default async function CodexPage({ params }: Props) {
  const { id } = await params;
  const result = await getCharacter(id);
  if (result.kind === "not-found") notFound();
  if (result.kind === "signed-out") return <SignedOut />;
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
        <Link href={`/c/${id}`}>← Back to the character</Link>
        <Link href={`/c/${id}/timeline`}>Timeline and time machine</Link>
        <PrintButton />
      </div>
      <article className="codex-book" style={classStyle(b?.classToken ?? null)}>
        <header className="codex-banner">
          <div className="codex-mark" aria-hidden="true">
            {b?.className?.[0] ?? "?"}
          </div>
          <div>
            <h1 className="codex-title">{b ? b.name : "Codex"}</h1>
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
          <h2>Gear</h2>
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
          <h2>Professions</h2>
          {!gearOk || !today ? (
            <NotSynced kind="char gear" character={spec} unreadable={unreadable.has("char gear")} />
          ) : today.professions.length === 0 ? (
            <p className="muted">{today.professionsAbsent ?? "None recorded."}</p>
          ) : (
            <ul className="codex-list">
              {today.professions.map((p) => (
                <li key={p.name}>
                  {p.name}: {dash(p.rank)} of {dash(p.max)}
                </li>
              ))}
            </ul>
          )}
          {today?.note ? (
            <>
              <h3>Note</h3>
              <blockquote className="codex-note">{today.note}</blockquote>
            </>
          ) : null}
        </section>

        <section className="codex-part">
          <h2>Talents</h2>
          {!tv ? (
            <NotSynced kind="talents char" character={spec} unreadable={unreadable.has("talents char")} />
          ) : (
            <>
              <p className="codex-sub">
                {dash(tv.spent)} points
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
          <h2>Journal</h2>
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
                    <p className="muted">{e.first ? "The oldest save wowlab has." : "No change."}</p>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>

        <p className="codex-foot">
          {b?.savedAt ? `As the game saved it on ${formatDate(b.savedAt)}. ` : ""}PvP records stay in the local
          tool: the crew book is never synced.
        </p>
      </article>
    </div>
  );
}
