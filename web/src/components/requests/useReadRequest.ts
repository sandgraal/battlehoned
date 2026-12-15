"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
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
  | { phase: "lost" };

const POLL_MS = 4000;
/** A page stops polling after this long; the request itself waits 24 hours. */
const POLL_LIMIT_MS = 30 * 60 * 1000;

/**
 * Queue a read request through this site's own route and poll it until it is
 * answered, refused or expired. No token is ever in the browser: both calls
 * carry the HttpOnly session cookie.
 */
export function useReadRequest(send: typeof fetch = fetch) {
  const [progress, setProgress] = useState<Progress>({ phase: "idle" });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const run = useRef(0);

  const stop = useCallback(() => {
    run.current += 1;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stop, [stop]);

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
      const id = queued.id;
      setProgress({ phase: "waiting", id });
      const started = Date.now();
      const poll = async () => {
        if (run.current !== mine) return;
        try {
          const reply = await send(`/api/requests?id=${encodeURIComponent(id)}`, {
            credentials: "same-origin",
            cache: "no-store",
          });
          if (reply.ok) {
            const view = (await reply.json()) as RequestView;
            if (run.current !== mine) return;
            if (view.status === "missing") { setProgress({ phase: "lost" }); return; }
            if (view.status !== "pending") { setProgress({ phase: "done", view }); return; }
          }
        } catch {
          // a failed poll is tried again
        }
        if (Date.now() - started > POLL_LIMIT_MS) return;
        timer.current = setTimeout(() => void poll(), POLL_MS);
      };
      timer.current = setTimeout(() => void poll(), POLL_MS);
    },
    [send, stop],
  );

  return { progress, ask, reset: () => { stop(); setProgress({ phase: "idle" }); } };
}
