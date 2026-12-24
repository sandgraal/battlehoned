"use client";

import { useSyncExternalStore } from "react";

import { formatDate, formatLocalDate } from "@/lib/format";

const never = () => () => {};

/** When a match started, in the reader's local time; the server, which cannot know it, says UTC. */
export function LocalTime({ iso }: { iso: string }) {
  const text = useSyncExternalStore(
    never,
    () => formatLocalDate(iso),
    () => formatDate(iso),
  );
  return (
    <time dateTime={iso} title={formatDate(iso)}>
      {text}
    </time>
  );
}
