"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";

import { Panel } from "@/components/ui/Panel";
import { GOALS, type Goal } from "@/lib/talentadvice";
import { pointsWords } from "@/lib/talentpoints";

/** The player's own figures the advice can lean on. */
export interface PurposeFacts {
  spent: number | null;
  pool: number | null;
  held: number | null;
  trees: { label: string; spent: number | null }[];
  /** Advice for each goal from the character's own data. */
  lines: Record<Goal, string[]>;
  /** Null with no finished battleground synced. */
  pvp: {
    matches: number;
    wins: number;
    deaths: number;
    faced: { name: string; matches: number }[];
  } | null;
}

/** Advice that is not drawn from anything battlehoned synced, and says so. */
const GENERAL: Record<Goal, string[]> = {
  pvp: [
    "Read the tooltips for talents that help you stay alive or stop an opponent acting; a damage figure measured on a standing target says little about a moving one.",
    "Keep one saved plan for PvP, so you can compare it with what you use elsewhere.",
  ],
  solo: [
    "Favour talents that cut the time between fights: what keeps your health and resources up matters as much as damage.",
    "Change a few points at a time, so you can tell what made the difference.",
  ],
  dungeon: [
    "Agree your job with the group first (holding enemies, healing or damage) and pick talents for that job.",
    "Damage that also hits several enemies tends to matter more in groups than in single fights.",
  ],
  raid: [
    "Ask your raid what it needs from your class before moving points; a talent that helps everyone can beat a personal gain.",
    "For damage, compare two builds in a simulator instead of guessing.",
  ],
};

const KEY = "wl-talent-goal";

function stored(): Goal {
  try {
    const v = window.localStorage.getItem(KEY);
    return GOALS.find((g) => g.id === v)?.id ?? "pvp";
  } catch {
    return "pvp";
  }
}

const subscribe = () => () => {};

export function PurposeGuide({ facts, simcHref }: { facts: PurposeFacts; simcHref: string }) {
  const remembered = useSyncExternalStore(subscribe, stored, (): Goal => "pvp");
  const [picked, setPicked] = useState<Goal | null>(null);
  const goal = picked ?? remembered;
  const info = GOALS.find((g) => g.id === goal);
  if (!info) return null;

  return (
    <Panel title="What are you speccing for?" id="purpose">
      <div className="goal-tabs" role="group" aria-label="What you play for">
        {GOALS.map((g) => (
          <button
            key={g.id}
            type="button"
            className="goal-tab"
            aria-pressed={goal === g.id}
            data-testid={`goal-${g.id}`}
            onClick={() => {
              setPicked(g.id);
              try {
                window.localStorage.setItem(KEY, g.id);
              } catch {
                // Storage is off: the choice lasts until the page is left.
              }
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- the site's own picture */}
            <img className="art-icon" src={`/art/goal-${g.id}.webp`} alt="" width={32} height={32} decoding="async" />
            {g.label}
          </button>
        ))}
      </div>
      <div className="goal-body" data-testid="goal-body">
        <section>
          <h3>From your data</h3>
          <ul>
            {facts.spent === null ? (
              <li data-testid="purpose-points-unknown">How many points you have spent is not known yet.</li>
            ) : (
              <li>
                {pointsWords(facts.spent, facts.held, facts.pool)}.
                {facts.trees.length ? ` By tree: ${facts.trees.map((t) => `${t.label} ${t.spent ?? "?"}`).join(", ")}.` : ""}
              </li>
            )}
            {goal === "pvp" && facts.pvp ? (
              <>
                <li>
                  {facts.pvp.matches} finished battleground{facts.pvp.matches === 1 ? "" : "s"}, {facts.pvp.wins} won, about{" "}
                  {(facts.pvp.deaths / facts.pvp.matches).toFixed(1)} deaths a match.
                </li>
                {facts.pvp.faced.length ? (
                  <li>
                    You have met these classes most:{" "}
                    {facts.pvp.faced.map((c) => `${c.name} (${c.matches})`).join(", ")}. Judge control and survival talents
                    against them.
                  </li>
                ) : null}
              </>
            ) : null}
            {goal === "pvp" && !facts.pvp ? (
              <li>No finished battleground is synced yet, so there is no PvP record to lean on.</li>
            ) : null}
            {goal === "dungeon" || goal === "raid" ? (
              <li>battlehoned syncs nothing about your {goal}s yet, so nothing here is drawn from them.</li>
            ) : null}
            {facts.lines[goal].map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
        <section>
          <h3>General advice (not from your data)</h3>
          <ul>
            {GENERAL[goal].map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          {goal === "raid" || goal === "dungeon" ? (
            <p className="small">
              <Link href={simcHref}>Compare builds with a simulator</Link>
            </p>
          ) : null}
        </section>
      </div>
    </Panel>
  );
}
