"use client";

import type { RoutingContext } from "@/lib/editor/sequence-model";
import { ROUTING_CONTEXTS } from "@/lib/editor/sequence-model";

/**
 * The version routing matrix (M4-04): the UI that maps each play context to a
 * Version (macro variant) — the `MetaData` context routing keys of
 * `docs/GSE_FORMAT.md` §2.1. Each context (Raid, PVP, Mythic+, …) plus the
 * `Default` fallback picks an integer key from the sparse `Versions` map, and the
 * select only offers versions that EXIST, so the editor never mints a dangling
 * route (AGENTS.md, "Integer keys stay integers"; the routing target is a version
 * NUMBER, never a string).
 *
 * Honesty (AGENTS.md, "No combat-state claims"): routing is the player choosing
 * which variant to use for a kind of content, or GSE's own out-of-combat version
 * selector picking it when you enter that content — NOT the macro detecting the
 * fight. GSE cannot read buffs, cooldowns, resources, health or enemy count. The
 * copy here says so and never implies in-combat detection.
 */

/** Human labels for the routing contexts. `Default` is the fallback, not a place. */
const CONTEXT_LABELS: Record<RoutingContext, string> = {
  Scenario: "Scenario",
  Arena: "Arena",
  PVP: "PvP (world / battleground)",
  Raid: "Raid",
  Mythic: "Mythic (raid)",
  MythicPlus: "Mythic+ dungeon",
  Heroic: "Heroic dungeon",
  Dungeon: "Dungeon",
  Timewalking: "Timewalking",
  Party: "Party",
  Default: "Default (any other content)",
};

export interface VersionRoutingProps {
  /** The integer keys of the versions that exist, ascending. */
  versionKeys: number[];
  /** The version a context currently routes to, or `undefined` when unset. */
  routeFor(context: RoutingContext): number | undefined;
  /** A display label for a version key (its `Label`, falling back to `Version N`). */
  versionLabel(key: number): string;
  /** Route a context to a version key, or clear it when the value is `undefined`. */
  onRoute(context: RoutingContext, versionKey: number | undefined): void;
}

const UNSET = "";

export function VersionRouting({
  versionKeys,
  routeFor,
  versionLabel,
  onRoute,
}: VersionRoutingProps) {
  return (
    <section
      data-testid="version-routing"
      aria-label="Version routing"
      className="rounded-md border border-line bg-surface p-4"
    >
      <h3 className="text-sm font-semibold tracking-wide text-fg-muted uppercase">
        Version routing
      </h3>
      <p className="mt-1 text-xs text-fg-muted">
        Choose which version runs for each kind of content. GSE picks the version out of combat when
        you enter that content — you set it here, the macro does not read the fight. Contexts you
        leave unset fall back to <span className="font-medium">Default</span>.
      </p>

      <ul className="mt-3 space-y-2">
        {ROUTING_CONTEXTS.map((context) => {
          const current = routeFor(context);
          const selectId = `route-${context}`;
          const isDefault = context === "Default";
          return (
            <li
              key={context}
              data-testid={`route-row-${context}`}
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <label htmlFor={selectId} className="text-sm text-fg">
                {CONTEXT_LABELS[context]}
              </label>
              <select
                id={selectId}
                data-testid={`route-select-${context}`}
                value={current ?? UNSET}
                onChange={(event) => {
                  const raw = event.target.value;
                  onRoute(context, raw === UNSET ? undefined : Number(raw));
                }}
                className="rounded-md border border-line bg-background px-2 py-1 text-sm text-fg"
              >
                <option value={UNSET}>
                  {isDefault ? "Unset (GSE uses version 1)" : "Use Default"}
                </option>
                {versionKeys.map((key) => (
                  <option key={key} value={key}>
                    [{key}] {versionLabel(key)}
                  </option>
                ))}
              </select>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
