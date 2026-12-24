import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PrintButton } from "@/components/character/PrintButton";
import { NotSynced } from "@/components/character/ReportPanel";
import { SignedOut } from "@/components/character/SignedOut";
import { attempt, banner } from "@/lib/character";
import { getCharacter } from "@/lib/characters";
import { formatDate } from "@/lib/format";
import { keyLabels } from "@/lib/advice";
import { characterFolder, cheatSheet, currentSpells, keyRows } from "@/lib/keybinds";
import { gameKeys } from "@/lib/gamekeys";
import { visible } from "@/lib/safetext";

import "../../../character.css";
import "../../../keybinds.css";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ all?: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const result = await getCharacter(id);
  const gear = result.kind === "ok" ? result.reports["char gear"]?.body : undefined;
  const b = gear ? attempt(() => banner(gear)) : null;
  return { title: b?.ok ? `Keys of ${b.value.name}` : "Cheat sheet" };
}

/** The keys as a printable sheet, one table per modifier: the local view's cheat sheet. */
export default async function CheatSheetPage({ params, searchParams }: Props) {
  const { id } = await params;
  const all = (await searchParams)?.all === "1";
  const result = await getCharacter(id);
  if (result.kind === "not-found") notFound();
  if (result.kind === "signed-out") return <SignedOut />;
  const { reports } = result;
  const binds = reports["binds list"];
  const coach = reports["binds coach"]?.body ?? null;
  const gear = reports["char gear"]?.body ?? null;
  const b = gear ? attempt(() => banner(gear)) : null;
  const unreadable = result.unreadable.includes("binds list");
  const record = await gameKeys(id);
  const saved = reports["char spells"]?.body ?? null;
  const current = saved ? attempt(() => currentSpells(saved, binds?.body ?? null, record)) : null;
  const spells = current?.ok ? current.value : saved;
  const sheet =
    binds && !unreadable
      ? attempt(() => {
          const rows = keyRows(binds.body, coach, keyLabels(spells), record);
          // Movement, menus and addon keys are left to "every key".
          if (!all) for (const [key, row] of rows) if (row.kind === "command") rows.delete(key);
          return cheatSheet(rows);
        })
      : null;
  const folder = characterFolder(binds?.body ?? null, coach);
  const name = b?.ok ? b.value.name : folder ? visible(folder) : "this character";

  return (
    <div className="codex" data-testid="cheat-sheet">
      <div className="codex-bar no-print">
        <Link href={`/c/${id}/keybinds`}>← Back to Keybinds</Link>
        <PrintButton />
      </div>
      <article className="codex-book kb-sheet">
        <h1 className="codex-title">Keys of {name}</h1>
        <p className="small no-print">
          <Link data-testid="sheet-all" href={`/c/${id}/keybinds/sheet${all ? "" : "?all=1"}`}>
            {all ? "Leave out movement and menu keys" : "Show movement and menu keys too"}
          </Link>
        </p>
        {!sheet?.ok ? (
          <NotSynced kind="binds list" unreadable={unreadable || sheet?.ok === false} />
        ) : sheet.value.length === 0 ? (
          <p>No key is bound.</p>
        ) : (
          <div className="kb-sheet-tables">
            {sheet.value.map((t) => (
              <table key={t.title} className="codex-table kb-sheet-table" data-testid="sheet-table">
                <caption>{t.title}</caption>
                <tbody>
                  {t.rows.map((r, i) => (
                    <tr key={i}>
                      <th scope="row" className="mono">
                        {r.cap}
                      </th>
                      <td title={r.raw}>{r.what}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
        )}
        {binds ? <p className="codex-foot">Keys as saved on {formatDate(binds.synced_at)}.</p> : null}
        <details className="explain no-print" data-testid="sheet-about">
          <summary>How this works</summary>
          <p>
            {all ? "It lists every key in your saved file" : "It lists your spells, macros, items and action bar keys"}
            , the game&apos;s defaults as the Battlehoned addon last saw them, and keys your spellbook or your combat log
            name.
            Changes you make on the Keybinds page are not on it until you apply them.
          </p>
        </details>
      </article>
    </div>
  );
}
