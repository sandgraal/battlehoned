"use client";

import { useId, useSyncExternalStore } from "react";

import { guessShell, parseShell, SHELL_LABEL, SHELLS, type Shell } from "@/lib/shellquote";

/**
 * Which shell the page's commands are written for (M26-19). The choice is
 * kept in this browser's localStorage only: no cookie, nothing sent. With no
 * choice kept, it is guessed from what the browser says about its system.
 * The server, and a page without JavaScript, always renders the POSIX form.
 */

const KEY = "battlehoned-shell";
const listeners = new Set<() => void>();
/** The choice when localStorage cannot keep it (a private window, or blocked). */
let unkept: Shell | null = null;

function stored(): Shell | null {
  try {
    return parseShell(window.localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

function guessed(): Shell {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return guessShell({ platform: nav.userAgentData?.platform, userAgent: nav.userAgent });
}

function current(): Shell {
  return unkept ?? stored() ?? guessed();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function setShell(shell: Shell): void {
  try {
    window.localStorage.setItem(KEY, shell);
    unkept = null;
  } catch {
    unkept = shell;
  }
  for (const l of listeners) l();
}

/** The shell to write commands for: "posix" on the server and before hydration. */
export function useShell(): Shell {
  return useSyncExternalStore(subscribe, current, () => "posix");
}

const noop = () => () => {};

/** Whether the page has hydrated: false on the server and without JavaScript. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

/**
 * The switch. Without JavaScript it renders disabled, on the POSIX form the
 * page shows. Every switch on a page moves together.
 */
export function ShellSwitch({ className, legend = "Commands for" }: { className?: string; legend?: string }) {
  const shell = useShell();
  const hydrated = useHydrated();
  const name = useId();
  return (
    <fieldset className={`shell-switch${className ? ` ${className}` : ""}`} data-testid="shell-switch">
      <legend className="small muted">{legend}</legend>
      {SHELLS.map((s) => (
        <label key={s} className="shell-option small">
          <input
            type="radio"
            name={name}
            value={s}
            checked={shell === s}
            disabled={!hydrated}
            data-testid={`shell-${s}`}
            onChange={() => {
              setShell(s);
            }}
          />{" "}
          {SHELL_LABEL[s]}
        </label>
      ))}
    </fieldset>
  );
}

/** One of two texts, by the chosen shell: for a command shown in a server component. */
export function ShellText({ posix, powershell }: Record<Shell, string>) {
  const shell = useShell();
  return <>{shell === "posix" ? posix : powershell}</>;
}
