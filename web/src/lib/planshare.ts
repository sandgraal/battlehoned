/**
 * One follower per plan (M30-29). Several components can show the same plan
 * (every addon row an "Update all" covers), and they share one loop: one
 * `GET` at a time and one re-read of the page when the plan ends. No React
 * here, so the unit tests subscribe as components do.
 */

import { followPlan, planEnded, STARTED, type Follow, type FollowDeps } from "./planfollow";

export interface Shown {
  /** Null until the first answer (or failure) worth showing. */
  follow: Follow | null;
  /** What the site last said of a waiting plan; null until it has. */
  claimed: boolean | null;
}

export const NOT_YET: Shown = { follow: null, claimed: null };

/** One loop's waits and requests, and how to drop them. */
export interface Run {
  deps: Omit<FollowDeps, "alive">;
  cancel: () => void;
}

interface Entry {
  shown: Shown;
  /** Each subscriber's `changed`, with how it re-reads the page. */
  listeners: Map<() => void, () => void>;
  stop: () => void;
}

export function planFollowers(open: () => Run) {
  const entries = new Map<string, Entry>();

  function tell(entry: Entry, shown: Shown) {
    entry.shown = shown;
    for (const changed of entry.listeners.keys()) changed();
  }

  function start(id: string, entry: Entry) {
    const run = open();
    let alive = true;
    entry.stop = () => {
      alive = false;
      run.cancel();
    };
    void followPlan(id, { ...run.deps, alive: () => alive }, (follow) => {
      const claimed = follow.phase === "waiting" && !follow.unreachable ? follow.claimed : entry.shown.claimed;
      const [refresh] = entry.listeners.values();
      tell(entry, { follow, claimed });
      if (planEnded(follow)) refresh?.();
    });
  }

  return {
    subscribe(id: string, changed: () => void, refresh: () => void): () => void {
      let entry = entries.get(id);
      if (!entry) {
        entry = { shown: NOT_YET, listeners: new Map(), stop: () => undefined };
        entries.set(id, entry);
        entry.listeners.set(changed, refresh);
        start(id, entry);
      } else {
        entry.listeners.set(changed, refresh);
      }
      const mine = entry;
      return () => {
        mine.listeners.delete(changed);
        // An ended plan is kept, so it is never asked about or re-read again.
        if (mine.listeners.size > 0 || (mine.shown.follow && planEnded(mine.shown.follow))) return;
        mine.stop();
        entries.delete(id);
      };
    },
    get(id: string): Shown {
      return entries.get(id)?.shown ?? NOT_YET;
    },
    /** Look again at a plan the page gave up on. */
    again(id: string): void {
      const entry = entries.get(id);
      if (entry?.shown.follow?.phase !== "gave-up") return;
      tell(entry, { follow: STARTED, claimed: entry.shown.claimed });
      start(id, entry);
    },
  };
}
