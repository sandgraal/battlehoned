import type { Metadata } from "next";

import { STORY, STORY_TITLE } from "@/lib/sandgraal";

// His story, word for word from docs/SANDGRAAL.md, and nothing else (M30-21).
export const metadata: Metadata = { title: STORY_TITLE };

export default function StoryPage() {
  const [first, ...rest] = STORY;
  return (
    <article className="panel" data-testid="his-story">
      <h1>{STORY_TITLE}</h1>
      <p>
        <strong>{first}</strong>
      </p>
      {rest.map((p) => (
        <p key={p}>{p}</p>
      ))}
    </article>
  );
}
