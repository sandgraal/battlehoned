"use client";

import { useEffect, useState } from "react";

import { CODE_LIFE_MS, DATA_WAIT_MS, nextDelay, progress, readConnection, type Connection } from "@/lib/connection";

/** One look at the player's computers: null when the site could not say. */
export async function lookAtComputers(): Promise<
  { kind: "ok"; connection: Connection } | { kind: "signed-out" | "unavailable" }
> {
  try {
    const res = await fetch("/api/account/connection", { cache: "no-store" });
    if (res.status === 401) return { kind: "signed-out" };
    if (!res.ok) return { kind: "unavailable" };
    const connection = readConnection(await res.json());
    return connection ? { kind: "ok", connection } : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

export type WatchState = "waiting" | "connected" | "sent" | "expired" | "stopped" | "signed-out" | "unchecked";

/**
 * Looks at the player's computers, gently, from when the setup line was made
 * until one new computer has connected and sent (or until the line expires, or
 * for a while after it connected when nothing has arrived). It looks only
 * while the page is showing, and stops when the page is left. `before` is
 * what was there when the line was made; with none (the site could not say),
 * nothing is compared and the page says to reload it.
 */
export function useConnectionWatch(before: Connection | null, started: number | null): WatchState {
  const [state, setState] = useState<WatchState>("waiting");
  useEffect(() => {
    if (started === null) return;
    if (before === null) {
      setState("unchecked");
      return;
    }
    setState("waiting");
    const t0 = started;
    const known = before;
    const run = { stopped: false, over: () => run.stopped };
    let timer: number | undefined;
    let connectedAt: number | null = null;

    const finish = (s: WatchState) => {
      run.stopped = true;
      setState(s);
    };

    async function look() {
      timer = undefined;
      if (run.stopped) return;
      const watched = Date.now() - t0;
      if (watched >= CODE_LIFE_MS) {
        finish("expired");
        return;
      }
      if (connectedAt !== null && Date.now() - connectedAt >= DATA_WAIT_MS) {
        finish("stopped");
        return;
      }
      if (document.visibilityState === "visible") {
        const seen = await lookAtComputers();
        if (run.over()) return;
        if (seen.kind === "signed-out") {
          finish("signed-out");
          return;
        }
        if (seen.kind === "ok") {
          const now = progress(known, seen.connection);
          if (now === "sent") {
            finish("sent");
            return;
          }
          if (now === "connected") {
            connectedAt ??= Date.now();
            setState("connected");
          }
        }
      }
      timer = window.setTimeout(() => void look(), nextDelay(Date.now() - t0));
    }

    const onVisible = () => {
      // Back on the page: look now, not at the next tick.
      if (document.visibilityState === "visible" && timer !== undefined) {
        window.clearTimeout(timer);
        timer = undefined;
        void look();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    timer = window.setTimeout(() => void look(), nextDelay(0));
    return () => {
      run.stopped = true;
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [before, started]);
  return state;
}

const WORDS: Record<WatchState, string> = {
  waiting: "Waiting for your computer. This page looks by itself; leave it open.",
  connected:
    "Your computer is connected. Your first matches and gear arrive after you have played and logged out. This page looks for about half an hour more, then stops; reload it later to see them. If setup said there is no character to send yet, play one, log out, close the game and run `battlehoned setup` again.",
  sent: "Your computer's first data has arrived. If the terminal is still asking questions, finish them: it is done when your prompt is back. Then reload this page to see your character.",
  expired: "This setup line has expired. Press the button to make a new one.",
  stopped:
    "Your computer is connected, but nothing has arrived yet, and this page has stopped looking. It arrives after you have played with the addon and logged out. If setup said there is no character to send yet, play one, log out, close the game and run `battlehoned setup` again. Reload this page later.",
  "signed-out": "You are signed out, so this page cannot look any more. Reload it, and sign in again if it asks.",
  unchecked: "This page cannot look for your computer by itself. Reload it after you have pasted the line.",
};

export function ConnectStatus({ state }: { state: WatchState }) {
  return (
    <p role="status" data-testid="connect-state" data-state={state}>
      {WORDS[state]}
    </p>
  );
}
