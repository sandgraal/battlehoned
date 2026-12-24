"use client";

import { useCallback, useSyncExternalStore } from "react";

import { formatDate, formatLocalDate } from "@/lib/format";

const never = () => () => {};

/** A backup's date in words: the reader's own time once the page runs, UTC before. */
export function useShownTime(): (iso: string | null) => string {
  const local = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  return useCallback(
    (iso) => (iso === null ? "an unknown date" : local ? formatLocalDate(iso) : formatDate(iso)),
    [local],
  );
}
