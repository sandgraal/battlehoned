"use client";

import { useId, useMemo, useState } from "react";

import {
  allSpells,
  createSpellResolver,
  CURRENT_GAME_VERSION,
  WOWHEAD_ATTRIBUTION_TEXT,
  wowheadSpellUrl,
} from "@gse/wow-data";

interface SpellFieldProps {
  /** Base id for the controls, so their labels associate correctly. */
  fieldId: string;
  /** The block's current spell-id payload as a string (empty when unset). */
  value: string;
  /**
   * Called with the next spell-id string when the name search or the id input
   * changes. The block always stores the integer id, never a name (AGENTS.md,
   * "no spell names where a spell id exists"); this component only feeds it one.
   */
  onIdChange(next: string): void;
}

/**
 * The Action block's spell payload with name search + resolved name/icon
 * feedback (M9-01). A player can find a spell by name — the search writes the
 * spell *id* the block stores — or type a raw id directly; either way the
 * resolved name and Wowhead-drawn icon show for a known id, and an unknown id
 * is kept as entered and flagged unresolved rather than lost.
 *
 * Names, ids and icons come from `@gse/wow-data` at {@link CURRENT_GAME_VERSION}
 * — the same version the editor validates against — never a string constant
 * (`.claude/rules/web.md`). The icon is drawn by the Wowhead tooltip widget
 * ({@link WowheadTooltips}) iconising the spell anchor; the app commits no
 * Blizzard image asset.
 */
export function SpellField({ fieldId, value, onIdChange }: SpellFieldProps) {
  const listId = useId();
  const resolver = useMemo(() => createSpellResolver(CURRENT_GAME_VERSION), []);
  // The name → id map behind the search: names de-duplicated for the datalist
  // (a name can sit on more than one id across ranks), each mapped to an id the
  // resolver confirms carries that name.
  const nameOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: string[] = [];
    for (const { name } of allSpells(CURRENT_GAME_VERSION)) {
      if (seen.has(name)) continue;
      seen.add(name);
      options.push(name);
    }
    return options;
  }, []);

  const [search, setSearch] = useState("");

  const trimmed = value.trim();
  const idNum = trimmed === "" ? undefined : Number(trimmed);
  const hasId = idNum !== undefined && Number.isInteger(idNum) && idNum > 0;
  const resolvedName = hasId ? resolver.nameOf(idNum) : undefined;
  const iconFileId = hasId ? resolver.iconOf(idNum) : undefined;

  function onSearchChange(next: string) {
    setSearch(next);
    const matchedId = resolver.idOf(next.trim());
    if (matchedId !== undefined) onIdChange(String(matchedId));
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${fieldId}-search`} className="text-xs font-medium text-fg-muted">
          Find a spell by name
        </label>
        <input
          id={`${fieldId}-search`}
          data-testid="spell-search"
          value={search}
          list={listId}
          placeholder={`Search WoW ${CURRENT_GAME_VERSION} spells…`}
          onChange={(event) => onSearchChange(event.target.value)}
          className="rounded-md border border-line bg-background px-2 py-1 text-sm text-fg"
        />
        <datalist id={listId} data-testid="spell-search-options">
          {nameOptions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={`${fieldId}-payload`} className="text-xs font-medium text-fg-muted">
          Spell id
        </label>
        <input
          id={`${fieldId}-payload`}
          data-testid="action-payload"
          value={value}
          inputMode="numeric"
          onChange={(event) => onIdChange(event.target.value)}
          className="rounded-md border border-line bg-background px-2 py-1 text-sm text-fg"
        />
      </div>

      {hasId ? (
        resolvedName !== undefined ? (
          <div
            data-testid="spell-resolved"
            data-spell-id={idNum}
            data-icon-file-id={iconFileId ?? ""}
            className="flex flex-col gap-1 rounded-md border border-line bg-background px-2 py-1.5 text-sm"
          >
            <div className="flex flex-wrap items-center gap-2">
              {/* The Wowhead widget draws the spell icon in front of this anchor
                  and renders its tooltip, keyed by id. The name label is a
                  meaningful fallback before the script loads or if it is
                  blocked. */}
              <a
                data-testid="spell-link"
                href={wowheadSpellUrl(idNum)}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-accent hover:underline"
              >
                {resolvedName}
              </a>
              <span className="text-xs text-fg-muted">
                #{idNum} · WoW {CURRENT_GAME_VERSION}
              </span>
            </div>
            <span className="text-[0.7rem] text-fg-muted">{WOWHEAD_ATTRIBUTION_TEXT}</span>
          </div>
        ) : (
          <p
            data-testid="spell-unresolved"
            className="rounded-md border border-warning/60 bg-warning/10 px-2 py-1.5 text-xs text-warning"
          >
            No spell with id {idNum} in the WoW {CURRENT_GAME_VERSION} data. It is kept as entered —
            it may be from another patch, or one this build does not carry.
          </p>
        )
      ) : null}
    </div>
  );
}
