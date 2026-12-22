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
  type Tab,
  switchCharacter,
  type ShellState,
} from "@/lib/nav";

const SECTION_ICON: Record<Section["key"], IconName> = {
  characters: "character",
  keybinds: "binds",
  backups: "backups",
  matches: "timeline",
  more: "setup",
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
    "/live": "live",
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

/** The groups of the More pages, in order, each with its links. */
function grouped(tabs: Tab[]): [string, Tab[]][] {
  const groups = new Map<string, Tab[]>();
  for (const t of tabs) groups.set(t.group ?? "", [...(groups.get(t.group ?? "") ?? []), t]);
  return [...groups];
}

/**
 * The "More" entry: a button that opens the list of every other page. It
 * opens with a click, a tap, Enter or Space; the arrow keys move through the
 * links, Escape closes it and gives the focus back, and a click outside, a
 * move to another page or the focus leaving it closes it. The list is
 * `position: fixed` so the row's sideways scrolling does not cut it off.
 */
function MoreMenu({ section, path, here }: { section: Section; path: string; here: boolean }) {
  const [at, setAt] = useState<{ left: number; top: number; path: string } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Open only for the page it was opened on, so a move to another page closes it.
  const place = at && at.path === path ? at : null;
  const shown = place !== null;
  const close = (back: boolean) => {
    setAt(null);
    if (back) button.current?.focus();
  };
  useEffect(() => {
    if (!shown) return;
    list.current?.querySelector<HTMLElement>("a")?.focus({ preventScroll: true });
    const away = (e: Event) => {
      const on = e.target as Node | null;
      if (on && (list.current?.contains(on) || button.current?.contains(on))) return;
      setAt(null);
    };
    const shut = () => {
      setAt(null);
    };
    document.addEventListener("pointerdown", away);
    window.addEventListener("resize", shut);
    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("resize", shut);
    };
  }, [shown]);
  function toggle() {
    const box = button.current?.getBoundingClientRect();
    if (shown || !box) {
      setAt(null);
      return;
    }
    const width = Math.min(320, window.innerWidth - 16);
    setAt({ left: Math.max(8, Math.min(box.left, window.innerWidth - width - 8)), top: box.bottom + 4, path });
  }
  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape" && shown) {
      e.preventDefault();
      close(true);
      return;
    }
    const links = [...(list.current?.querySelectorAll<HTMLElement>("a") ?? [])];
    if (!shown || !links.length) return;
    const now = links.indexOf(document.activeElement as HTMLElement);
    const to =
      e.key === "ArrowDown" ? (now + 1) % links.length
      : e.key === "ArrowUp" ? (now <= 0 ? links.length - 1 : now - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? links.length - 1
      : -1;
    if (to >= 0) {
      e.preventDefault();
      links[to]?.focus();
    }
  }
  return (
    <div
      className="more"
      onKeyDown={onKey}
      onBlur={(e) => {
        if (shown && !e.currentTarget.contains(e.relatedTarget)) setAt(null);
      }}
    >
      <button
        ref={button}
        type="button"
        className="more-button"
        aria-expanded={shown}
        aria-controls={shown ? "more-list" : undefined}
        aria-current={here ? "page" : undefined}
        data-testid="more-button"
        onClick={toggle}
      >
        <Icon name={SECTION_ICON.more} />
        {section.label}
        <span aria-hidden="true" className="more-caret">
          ▾
        </span>
      </button>
      {place ? (
        <div id="more-list" ref={list} className="more-list" style={{ left: place.left, top: place.top, maxHeight: `calc(100dvh - ${place.top + 8}px)` }} data-testid="more-list">
          {grouped(section.tabs).map(([group, tabs]) => (
            <div key={group} role="group" aria-labelledby={`more-group-${group.replace(/\W+/g, "-")}`}>
              <p className="more-group" id={`more-group-${group.replace(/\W+/g, "-")}`}>
                {group}
              </p>
              {tabs.map((t) => (
                <Link key={t.href} href={t.href} aria-current={t.href === path ? "page" : undefined}>
                  {t.label}
                </Link>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The header's sections: one row that scrolls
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
        {sections(path, state).map((s) =>
          s.key === "more" ? (
            <MoreMenu key={s.key} section={s} path={path} here={open === "more"} />
          ) : (
            <Link key={s.key} href={s.href} aria-current={s.key === open ? "page" : undefined}>
              <Icon name={SECTION_ICON[s.key]} />
              {s.label}
            </Link>
          ),
        )}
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
  const found = sections(path, state).find((s) => s.key === sectionOf(path));
  // Under More, the page's own group: the addons' pages, or the setup pages.
  const group = found?.key === "more" ? found.tabs.find((t) => path === t.href || path.startsWith(`${t.href}/`))?.group : undefined;
  const open = found && group ? { ...found, tabs: found.tabs.filter((t) => t.group === group) } : found;
  if (!open || open.tabs.length === 0 || (found?.key === "more" && !group)) return null;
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
