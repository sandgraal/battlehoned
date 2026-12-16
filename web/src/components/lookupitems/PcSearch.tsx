"use client";

import { useState } from "react";

import { FlavorSelect } from "@/components/requests/FlavorSelect";
import { flavorChoice } from "@/lib/flavorchoice";
import { OptInNote, RequestState } from "@/components/requests/RequestState";
import { useReadRequest } from "@/components/requests/useReadRequest";
import { LOOKUP_KINDS, wordsProblem, type LookupKind } from "@/lib/requests";

const LABELS: Record<LookupKind, string> = { item: "Items", npc: "NPCs", quest: "Quests", object: "Objects" };

/** What the page offers: anything, then each kind `lookup` searches. */
export const KINDS: readonly (readonly [string, string])[] = [["", "Anything"], ...LOOKUP_KINDS.map((k) => [k, LABELS[k]] as const)];

/**
 * Items, NPCs, quests and objects, searched in the game data your own computer has
 * already cached (a `lookup` read request; nothing is downloaded there).
 */
export function PcSearch({ flavors = [], initial = "" }: { flavors?: readonly string[]; initial?: string }) {
  const { progress, ask, retry } = useReadRequest();
  const [words, setWords] = useState(initial);
  const [kind, setKind] = useState("");
  const [flavor, setFlavor] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const busy = progress.phase === "sending" || progress.phase === "waiting";

  return (
    <form
      data-testid="pc-search"
      onSubmit={(e) => {
        e.preventDefault();
        const bad = wordsProblem(words);
        setProblem(bad);
        if (bad) return;
        void ask({
          command: "lookup",
          args: { flavor: flavorChoice(flavors, flavor), text: words.trim(), kind: kind === "" ? null : (kind as LookupKind), limit: 25 },
        });
      }}
    >
      <FlavorSelect flavors={flavors} value={flavor} onChange={setFlavor} id="pc-search-flavor" />{" "}
      <label htmlFor="pc-search-text">Name (an item, an NPC, a quest or an object)</label>
      <input id="pc-search-text" data-testid="pc-search-text" value={words} maxLength={100} onChange={(e) => { setWords(e.target.value); }} />{" "}
      <label htmlFor="pc-search-kind">Kind</label>
      <select id="pc-search-kind" value={kind} onChange={(e) => { setKind(e.target.value); }}>
        {KINDS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>{" "}
      <button type="submit" className="button" data-testid="pc-search-go" disabled={busy}>
        Ask my PC
      </button>
      {problem ? (
        <p role="alert" data-testid="pc-search-problem">
          {problem}
        </p>
      ) : null}
      <OptInNote />
      <RequestState progress={progress} retry={retry} />
    </form>
  );
}
