"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { followPlan, planEnded, STARTED, type Follow } from "@/lib/planfollow";

/**
 * Follow one queued plan (M30-29). When it ends the page's server-rendered
 * data is read again, once, and `onEnd` is called. `again` looks once more
 * after the page gave up.
 */
export function usePlanFollow(id: string, onEnd?: () => void): { follow: Follow; again: () => void } {
  const [follow, setFollow] = useState<Follow>(STARTED);
  const [round, setRound] = useState(0);
  const router = useRouter();
  const ended = useRef(onEnd);
  useEffect(() => {
    ended.current = onEnd;
  });

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unhide: (() => void) | undefined;
    void followPlan(
      id,
      {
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
        alive: () => alive,
      },
      (next) => {
        setFollow(next);
        if (planEnded(next)) {
          ended.current?.();
          router.refresh();
        }
      },
    );
    return () => {
      alive = false;
      clearTimeout(timer);
      unhide?.();
    };
  }, [id, round, router]);

  return {
    follow,
    again: () => {
      setFollow(STARTED);
      setRound((r) => r + 1);
    },
  };
}
