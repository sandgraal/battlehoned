import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PrintButton } from "@/components/character/PrintButton";
import { NotSynced } from "@/components/character/ReportPanel";
import { SignedOut } from "@/components/character/SignedOut";
import { attempt, banner } from "@/lib/character";
import { getCharacter } from "@/lib/characters";
import { formatDate } from "@/lib/format";
import { characterFolder, cheatSheet, keyRows } from "@/lib/keybinds";
import { visible } from "@/lib/safetext";

import "../../../character.css";
import "../../../keybinds.css";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const result = await getCharacter(id);
  const gear = result.kind === "ok" ? result.reports["char gear"]?.body : undefined;
  const b = gear ? attempt(() => banner(gear)) : null;
  return { title: b?.ok ? `Keys of ${b.value.name}` : "Cheat sheet" };
}

/** The keys as a printable sheet, one table per modifier: the local view's cheat sheet. */
export default async function CheatSheetPage({ params }: Props) {
  const { id } = await params;
  const result = await getCharacter(id);
  if (result.kind === "not-found") notFound();
  if (result.kind === "signed-out") return <SignedOut />;
  const { reports } = result;
  const binds = reports["binds list"];
  const coach = reports["binds coach"]?.body ?? null;
  const gear = reports["char gear"]?.body ?? null;
  const b = gear ? attempt(() => banner(gear)) : null;
  const unreadable = result.unreadable.includes("binds list");
  const sheet = binds && !unreadable ? attempt(() => cheatSheet(keyRows(binds.body, coach))) : null;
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
                      <td>{r.what}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
        )}
        <p className="codex-foot">
          {binds ? `As the game's files had them when synced on ${formatDate(binds.synced_at)}. ` : ""}Changes you make on the
          Keybinds page are not on it until you apply them with wowlab.
        </p>
      </article>
    </div>
  );
}
