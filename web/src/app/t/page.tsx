import type { Metadata } from "next";

import { SharedStory } from "@/components/timeline/SharedStory";

import "../c/character.css";

export const metadata: Metadata = { title: "A character's story" };

/** A shared timeline (M28-05). It reads nothing: the story is in the link's fragment. */
export default function StoryPage() {
  return (
    <div className="char-page sub-page">
      <header className="sub-head">
        <h1>A character&apos;s story</h1>
      </header>
      <SharedStory />
    </div>
  );
}
