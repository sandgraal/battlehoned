"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  pollRequest,
  queueWords,
  type QueueRequestResult,
  type ReadRequest,
  type RequestView,
} from "@/lib/requests";

/** Where a request is: nothing asked, being sent, queued and waiting, or ended. */
export type Progress =
  | { phase: "idle" }
  | { phase: "sending" }
  | { phase: "refused-to-queue"; words: string }
  | { phase: "waiting"; id: string }
  | { phase: "done"; view: RequestView }
  | { phase: "lost" }
  /** The page stopped checking after `POLL_LIMIT_MS`; the request may still be answered. */
  | { phase: "gave-up"; id: string }
  | { phase: "signed-out" };


// Not `fetch` itself: the poll calls it as `deps.send`, and a browser refuses fetch called on another object.
const browserFetch: typeof fetch = (url, init) => fetch(url, init);

/**
 * Queue a read request through this site's own route and poll it until it is
 * answered, refused or expired. No token is ever in the browser: both calls
 * carry the HttpOnly session cookie.
 */
export function useReadRequest(send: typeof fetch = browserFetch) {
  const [progress, setProgress] = useState<Progress>({ phase: "idle" });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const run = useRef(0);

  const stop = useCallback(() => {
    run.current += 1;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  const watch = useCallback(
    (id: string, mine: number) => {
      setProgress({ phase: "waiting", id });
      void pollRequest(id, {
        send,
        sleep: (ms) =>
          new Promise((resolve) => {
            timer.current = setTimeout(resolve, ms);
          }),
        now: () => Date.now(),
        alive: () => run.current === mine,
      }).then((done) => {
        if (done.end === "stopped") return;
        if (done.end === "signed-out") setProgress({ phase: "signed-out" });
        else if (done.end === "gave-up") setProgress({ phase: "gave-up", id });
        else setProgress(done.view.status === "missing" ? { phase: "lost" } : { phase: "done", view: done.view });
      });
    },
    [send],
  );

  /** Look again at a request the page gave up on. */
  const retry = useCallback(
    (id: string) => {
      stop();
      watch(id, run.current);
    },
    [stop, watch],
  );

  const ask = useCallback(
    async (request: ReadRequest) => {
      stop();
      const mine = run.current;
      setProgress({ phase: "sending" });
      let queued: QueueRequestResult;
      try {
        const reply = await send("/api/requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ command: request.command, args: request.args }),
          credentials: "same-origin",
          cache: "no-store",
        });
        const said: unknown = await reply.json().catch(() => null);
        const o = typeof said === "object" && said !== null ? (said as Record<string, unknown>) : {};
        if (reply.status === 401) queued = { kind: "signed-out" };
        else if (o.kind === "queued" && typeof o.id === "string" && typeof o.expiresAt === "string") {
          queued = { kind: "queued", id: o.id, expiresAt: o.expiresAt };
        } else if (o.kind === "no-device" || o.kind === "too-many") queued = { kind: o.kind };
        else queued = { kind: "failed" };
      } catch {
        queued = { kind: "failed" };
      }
      if (run.current !== mine) return;
      if (queued.kind !== "queued") {
        setProgress({ phase: "refused-to-queue", words: queueWords(queued) });
        return;
      }
      watch(queued.id, mine);
    },
    [send, stop, watch],
  );

  return { progress, ask, retry, reset: () => { stop(); setProgress({ phase: "idle" }); } };
}
