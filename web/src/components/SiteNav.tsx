"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { Icon, type IconName } from "@/components/Art";
import {
  currentCharacter,
  sectionOf,
  sections,
  SIGNED_OUT,
  type Section,
  switchCharacter,
  type ShellState,
} from "@/lib/nav";

const SECTION_ICON: Record<Section["key"], IconName> = {
  characters: "character",
  addons: "addons",
  backups: "backups",
  live: "live",
  advanced: "setup",
};

/** The icon of a tab, by where it goes; a tab with none is words only. */
function tabIcon(href: string): IconName | undefined {
  const page = href.replace(/^\/c\/[^/]+/, "/c");
  const icons: Record<string, IconName> = {
    "/characters": "character",
    "/c": "gear",
    "/c/keybinds": "binds",
    "/c/opponents": "opponents",
    "/c/readiness": "readiness",
    "/c/talents": "talents",
    "/c/timeline": "timeline",
    "/c/simc": "simulation",
    "/c/practice": "practice",
    "/crew": "crew",
    "/backups": "backups",
    "/addons": "addons",
    "/sync": "setup",
    "/privacy": "privacy",
  };
  return icons[page];
}

const State = createContext<ShellState>(SIGNED_OUT);

function asState(v: unknown): ShellState | null {
  const s = v as Partial<ShellState> | null;
  return s && typeof s.signedIn === "boolean" && Array.isArray(s.characters) ? (s as ShellState) : null;
}

/**
 * The header's knowledge of the visitor. With `demo`, the demo characters as
 * given; without, asked of `/api/shell` on each path, so signing in or out
 * changes the header.
 */
export function ShellProvider({ demo, children }: { demo: ShellState | null; children: ReactNode }) {
  const path = usePathname();
  const [asked, setAsked] = useState<ShellState>(SIGNED_OUT);
  useEffect(() => {
    if (demo) return;
    let gone = false;
    fetch("/api/shell", { cache: "no-store" })
      .then((r) => r.json() as Promise<unknown>)
      .then((v) => {
        const state = asState(v);
        if (!gone && state) setAsked(state);
      })
      .catch(() => {
        // The header stays as it is: signed out. Each page checks for itself.
      });
    return () => {
      gone = true;
    };
  }, [demo, path]);
  return <State.Provider value={demo ?? asked}>{children}</State.Provider>;
}

/** Brings a current link past a scrolling row's edge into it, sideways only. */
function useShown() {
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = row.current;
    const here = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !here) return;
    const left = here.offsetLeft - nav.offsetLeft;
    if (left < nav.scrollLeft || left + here.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = left;
  });
  return row;
}

/** "/" or Ctrl/Cmd+K opens the search, unless the key is being typed somewhere or bound on the keybinds pages. */
function useSearchKey(path: string, open: (href: string) => void) {
  useEffect(() => {
    if (path.includes("/keybinds")) return;
    function onKey(e: KeyboardEvent) {
      const slash = e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey;
      const palette = e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey) && !e.altKey;
      if (e.defaultPrevented || (!slash && !palette)) return;
      const on = e.target as HTMLElement | null;
      if (on && (on.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(on.tagName))) return;
      e.preventDefault();
      const box = document.querySelector<HTMLInputElement>('[data-testid="search-input"]');
      if (box) box.focus();
      else open("/search");
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [path, open]);
}

/**
 * The header's sections, as `wowlab ui` draws its own: one row that scrolls
 * sideways, then the character picker and the account link.
 */
export function SiteNav() {
  const path = usePathname();
  const router = useRouter();
  const state = useContext(State);
  const row = useShown();
  const open = sectionOf(path);
  const current = currentCharacter(path, state);
  useSearchKey(path, (href) => {
    router.push(href);
  });
  return (
    <>
      <nav ref={row} className="sections" aria-label="Site">
        {sections(path, state).map((s) => (
          <Link key={s.key} href={s.href} aria-current={s.key === open ? "page" : undefined}>
            <Icon name={SECTION_ICON[s.key]} />
            {s.label}
          </Link>
        ))}
      </nav>
      <Link href="/search" className="search-link" aria-current={path === "/search" ? "page" : undefined} data-testid="search-link">
        <Icon name="search" size={16} />
        <span className="search-word">Search</span> <kbd aria-hidden="true">/</kbd>
      </Link>
      <div className="header-end">
        {state.characters.length > 0 ? (
          <label className="switcher">
            <span className="unseen">Character</span>
            <select
              data-testid="character-switcher"
              value={state.characters.some((c) => c.id === current) ? (current ?? "") : ""}
              onChange={(e) => {
                if (e.target.value) router.push(switchCharacter(path, e.target.value));
              }}
            >
              <option value="" disabled>
                Character…
              </option>
              {state.characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <Link href="/me" className="account-link" data-testid="account-link">
          {state.signedIn ? "My account" : "Sign in"}
        </Link>
      </div>
    </>
  );
}

/** The current section's own row of tabs, at the top of the page's pane. */
export function SectionTabs() {
  const path = usePathname();
  const state = useContext(State);
  const row = useShown();
  const open = sections(path, state).find((s) => s.key === sectionOf(path));
  if (!open || open.tabs.length === 0) return null;
  return (
    <nav ref={row} className="tabs" aria-label={`${open.label} pages`} data-testid="section-tabs">
      {open.tabs.map((t) => {
        const icon = tabIcon(t.href);
        return (
        <Link key={t.href} href={t.href} aria-current={t.href === path || (t.href.endsWith("/keybinds") && path === `${t.href}/sheet`) || (t.href.endsWith("/matches") && path.startsWith(`${t.href}/`)) ? "page" : undefined}>
          {icon ? <Icon name={icon} size={18} /> : null}
          {t.label}
        </Link>
        );
      })}
    </nav>
  );
}
