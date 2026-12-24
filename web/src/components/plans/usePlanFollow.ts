"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

import { planEnded } from "@/lib/planfollow";
import { NOT_YET, planFollowers, type Run, type Shown } from "@/lib/planshare";

/** One loop's waits and requests in this browser. */
function browserRun(): Run {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unhide: (() => void) | undefined;
  return {
    deps: {
      // Not `send: fetch`: a browser refuses fetch called on another object.
      send: (url, init) => fetch(url, init),
      sleep: (ms) =>
        new Promise((resolve) => {
          timer = setTimeout(resolve, ms);
        }),
      visible: () =>
        new Promise((resolve) => {
          if (!document.hidden) {
            resolve();
            return;
          }
          const shown = () => {
            if (document.hidden) return;
            unhide?.();
            resolve();
          };
          unhide = () => {
            document.removeEventListener("visibilitychange", shown);
          };
          document.addEventListener("visibilitychange", shown);
        }),
      now: () => Date.now(),
    },
    cancel: () => {
      clearTimeout(timer);
      unhide?.();
    },
  };
}

const followers = planFollowers(browserRun);

/**
 * Follow one queued plan (M30-29), shared by every component showing it. When
 * it ends the page's server-rendered data is read again, once, and `onEnd` is
 * called. `again` looks once more after the page gave up.
 */
export function usePlanFollow(id: string, onEnd?: () => void): Shown & { again: () => void } {
  const router = useRouter();
  const subscribe = useCallback(
    (changed: () => void) =>
      followers.subscribe(id, changed, () => {
        router.refresh();
      }),
    [id, router],
  );
  const shown = useSyncExternalStore(
    subscribe,
    () => followers.get(id),
    () => NOT_YET,
  );
  const ended = useRef(onEnd);
  useEffect(() => {
    ended.current = onEnd;
  });
  const over = shown.follow !== null && planEnded(shown.follow);
  useEffect(() => {
    if (over) ended.current?.();
  }, [over]);

  return {
    ...shown,
    again: () => {
      followers.again(id);
    },
  };
}
