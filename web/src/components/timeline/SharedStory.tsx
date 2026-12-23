"use client";

import { useSyncExternalStore } from "react";

import { decodeStory } from "@/lib/story";

import { StoryCard } from "./StoryCard";

function subscribe(change: () => void) {
  window.addEventListener("hashchange", change);
  return () => {
    window.removeEventListener("hashchange", change);
  };
}

/** The story the address holds, read in the browser. */
export function SharedStory() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => null);
  if (hash === null) return <p className="muted">Reading the link…</p>;
  const story = decodeStory(hash);
  if (!story) {
    return (
      <p data-testid="story-none">
        This link holds no story. It may have been cut off on the way: ask for the whole address again.
      </p>
    );
  }
  return (
    <>
      <p className="small muted" data-testid="story-unchecked">
        A player made this from their own character. Everything shown travels in the link, so battlehoned cannot check it.
      </p>
      <StoryCard story={story} />
    </>
  );
}
