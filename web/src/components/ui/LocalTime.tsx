"use client";

import { useSyncExternalStore } from "react";

import { formatDate, formatLocalDate } from "@/lib/format";

const never = () => () => {};

/** A date and time in the reader's local time; the server, which cannot know it, says UTC (also the title). */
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
