import Link from "next/link";

import { attempt, banner } from "@/lib/character";
import { getCharacter } from "@/lib/characters";
import { SETTINGS_CHECK } from "@/lib/settingsCheck";

/** The character's name from its synced gear report, or null. */
export async function characterName(id: string): Promise<string | null> {
  const result = await getCharacter(id);
  if (result.kind !== "ok") return null;
  const gear = result.reports["char gear"]?.body;
  const b = gear ? attempt(() => banner(gear)) : null;
  return b?.ok ? b.value.name : null;
}

/** The heading of a character's sub-page, with the way back and across. */
export function Subhead({
  id,
  title,
  name,
  current,
  demo,
}: {
  id: string;
  title: string;
  name: string | null;
  current: "practice" | "state";
  demo: boolean;
}) {
  return (
    <header className="page-head sub-head">
      <p className="private-note" data-testid="private-note">
        <span aria-hidden="true">🔒</span> Only you see this page.
        {demo ? " In this preview it shows a demo character's synced reports." : null}
      </p>
      <h1>
        {title}
        {name ? <span className="sub-name"> · {name}</span> : null}
      </h1>
      <nav className="char-jump" aria-label="Character">
        <Link href={`/c/${id}`}>← Character</Link>
        {current === "practice" ? (
          <Link href={`/c/${id}/state`}>{SETTINGS_CHECK}</Link>
        ) : (
          <Link href={`/c/${id}/practice`}>Practice</Link>
        )}
      </nav>
    </header>
  );
}
