"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { searchEntries, type SearchEntry } from "@/lib/searchmatch";

export type SearchType = "all" | "character" | "item";

const TYPES: readonly (readonly [SearchType, string])[] = [
  ["all", "Everything"],
  ["character", "A character"],
  ["item", "An item"],
];

/**
 * One box for anything: the player's own things filter as they type; Enter
 * asks Blizzard, by the page's own address, so a result can be shared and the
 * form works without JavaScript.
 */
export function SearchBox({
  entries,
  query,
  type,
  region,
}: {
  entries: SearchEntry[];
  query: string;
  type: SearchType;
  region: string;
}) {
  const [words, setWords] = useState(query);
  const [kind, setKind] = useState(type);
  const [where, setWhere] = useState(region);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  useEffect(() => {
    input.current?.focus();
  }, []);
  const groups = searchEntries(entries, words);
  const first = groups[0]?.hits[0];

  return (
    <>
      <form
        role="search"
        method="get"
        action="/search"
        className="search-form"
        onSubmit={(e) => {
          e.preventDefault();
          router.push(`/search?${new URLSearchParams({ q: words.trim(), type: kind, region: where }).toString()}`);
        }}
      >
        <input
          ref={input}
          type="search"
          name="q"
          value={words}
          maxLength={60}
          placeholder="A character, an item, an addon, a backup…"
          aria-label="Search"
          autoComplete="off"
          data-testid="search-input"
          onChange={(e) => {
            setWords(e.target.value);
          }}
        />
        <select name="type" value={kind} aria-label="What to ask Blizzard for" data-testid="search-type" onChange={(e) => { setKind(e.target.value as SearchType); }}>
          {TYPES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select name="region" value={where} aria-label="Region" data-testid="search-region" onChange={(e) => { setWhere(e.target.value); }}>
          {["us", "eu", "kr", "tw"].map((r) => (
            <option key={r} value={r}>
              {r.toUpperCase()}
            </option>
          ))}
        </select>
        <button type="submit" className="button" data-testid="search-go">
          Search
        </button>
      </form>
      <p className="small muted">
        Your own things appear as you type. Enter also asks Blizzard: a character by both names, or an item by name.
      </p>
      {words.trim() ? (
        <section aria-label="In your things" data-testid="search-own">
          {groups.length === 0 ? <p className="muted">Nothing of yours matches.</p> : null}
          <div className="search-groups">
            {groups.map((g) => (
              <div key={g.group} className="panel" data-testid="search-group" data-group={g.group}>
                <h2>
                  {g.group} <span className="view-count">{g.total}</span>
                </h2>
                <ul className="search-hits">
                  {g.hits.map((h) => (
                    <li key={`${h.href}\u0000${h.title}\u0000${h.sub}`}>
                      <Link href={h.href} data-testid="search-hit" aria-current={h === first ? "true" : undefined}>
                        <strong>{h.title}</strong>
                        <span className="small muted">{h.sub}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
