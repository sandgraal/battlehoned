import { formatDate } from "@/lib/format";
import { classBackdrop } from "@/lib/scenery";
import type { Story } from "@/lib/story";

/** One shared story, drawn: the preview beside the boxes, and the page behind a link. */
export function StoryCard({ story }: { story: Story }) {
  const art = classBackdrop(story.cls);
  return (
    <article className="story" data-testid="story">
      <header className="story-head" style={art ? { backgroundImage: `url(${art})` } : undefined}>
        <h2>{story.name ?? "An adventurer"}</h2>
        <p>
          {story.level !== null ? `Level ${story.level}` : "Level unknown"}
          {art && story.cls ? ` ${story.cls.charAt(0)}${story.cls.slice(1).toLowerCase()}` : ""}
          {story.itemLevel !== null ? ` · item level ${story.itemLevel}` : ""}
        </p>
        <p className="small">
          {story.saves} save{story.saves === 1 ? "" : "s"} on record
          {story.from && story.to ? `, ${formatDate(story.from)} to ${formatDate(story.to)}` : ""}
        </p>
      </header>
      {story.battles ? (
        <p data-testid="story-battles">
          <strong className="gold">{story.battles.matches}</strong> battlegrounds: {story.battles.wins} won,{" "}
          {story.battles.losses} lost
        </p>
      ) : null}
      {story.professions.length ? <p>{story.professions.join(" · ")}</p> : null}
      {story.moments.length ? (
        <ol className="tl-list">
          {story.moments.map((m, i) => (
            <li key={`${m.at}-${i}`} className="tl-entry">
              <div className="tl-when">
                <time dateTime={m.at}>{formatDate(m.at)}</time>
              </div>
              <p>{m.text}</p>
            </li>
          ))}
        </ol>
      ) : null}
      {story.gear.length ? (
        <ul className="story-gear" data-testid="story-gear">
          {story.gear.map((g, i) => (
            <li key={`${g.slot}-${i}`}>
              <span className="muted">{g.slot}</span> {g.name}
              {g.itemLevel !== null ? <span className="muted"> ({g.itemLevel})</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}
