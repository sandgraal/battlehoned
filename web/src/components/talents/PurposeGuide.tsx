"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";

import { Panel } from "@/components/ui/Panel";

/** The player's own figures the advice can lean on. */
export interface PurposeFacts {
  spent: number | null;
  pool: number | null;
  trees: { label: string; spent: number | null }[];
  plans: string[];
  /** Null with no finished battleground synced. */
  pvp: {
    matches: number;
    wins: number;
    deaths: number;
    faced: { name: string; matches: number }[];
  } | null;
}

type Goal = "pvp" | "solo" | "dungeon" | "raid";

const GOALS: { id: Goal; label: string; plan: RegExp }[] = [
  { id: "pvp", label: "PvP", plan: /pvp|bg|arena|twink/i },
  { id: "solo", label: "Solo", plan: /solo|level|farm|quest/i },
  { id: "dungeon", label: "Dungeon", plan: /dungeon|group|heroic|tank|heal/i },
  { id: "raid", label: "Raid", plan: /raid|boss/i },
];

/** Advice that is not drawn from anything wowlab synced, and says so. */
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
  const plans = facts.plans.filter((p) => info.plan.test(p));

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
            {facts.spent !== null ? (
              <li>
                {facts.spent}
                {facts.pool !== null ? ` of at most ${facts.pool}` : ""} points spent
                {facts.trees.length ? `: ${facts.trees.map((t) => `${t.label} ${t.spent ?? "?"}`).join(", ")}` : ""}.
              </li>
            ) : null}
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
              <li>wowlab syncs nothing about your {goal}s yet, so nothing here is drawn from them.</li>
            ) : null}
            <li>
              {plans.length
                ? `Saved plans that look made for this: ${plans.join(", ")}. Choose one under “Start from” below.`
                : `No saved plan is named for this yet. Put “${goal}” in a plan's name when you save it and it shows up here.`}
            </li>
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
