"use client";

import { useState, useSyncExternalStore } from "react";

import { CopyButton } from "@/components/character/CopyButton";
import { encodeStory, type Story } from "@/lib/story";

import { StoryCard } from "./StoryCard";

const PARTS = [
  { id: "name", label: "My character's name" },
  { id: "moments", label: "Highlights with their dates" },
  { id: "gear", label: "The gear I wear now" },
  { id: "professions", label: "Professions" },
  { id: "battles", label: "My battleground totals" },
] as const;

type Part = (typeof PARTS)[number]["id"];

const subscribe = () => () => {};

/** Tick what to show, read the preview, copy the link. Nothing is uploaded. */
export function ShareStory({ full }: { full: Story }) {
  const [on, setOn] = useState<Record<Part, boolean>>({
    name: false,
    moments: true,
    gear: false,
    professions: true,
    battles: false,
  });
  const origin = useSyncExternalStore(subscribe, () => window.location.origin, () => "");
  const story: Story = {
    ...full,
    name: on.name ? full.name : null,
    moments: on.moments ? full.moments : [],
    from: on.moments ? full.from : null,
    to: on.moments ? full.to : null,
    gear: on.gear ? full.gear : [],
    professions: on.professions ? full.professions : [],
    battles: on.battles ? full.battles : null,
  };
  const link = `${origin}/t#${encodeStory(story)}`;
  return (
    <section className="panel" aria-labelledby="share-title">
      <h2 id="share-title">Share your story</h2>
      <details className="share-story" data-testid="share-story">
        <summary>Choose what to show and get a link</summary>
        <p className="small muted">
          The link always holds your class, level, item level and number of saves; anything else only when ticked. It
          all travels inside the link: nothing is uploaded or stored, and no other player appears in it. Anyone you
          give it to can read it, and you cannot take it back.
        </p>
        <fieldset className="share-parts">
          <legend>Include</legend>
          {PARTS.filter((p) => p.id !== "battles" || full.battles).map((p) => (
            <label key={p.id}>
              <input
                type="checkbox"
                checked={on[p.id]}
                onChange={(e) => { setOn({ ...on, [p.id]: e.target.checked }); }}
              />{" "}
              {p.label}
            </label>
          ))}
        </fieldset>
        <StoryCard story={story} />
        <div className="share-row">
          <CopyButton text={link} label="Copy the link" testId="story-copy" />
          <a className="button button-ghost" href={link} target="_blank" rel="noopener noreferrer" data-testid="story-open">
            Open it
          </a>
        </div>
      </details>
    </section>
  );
}
