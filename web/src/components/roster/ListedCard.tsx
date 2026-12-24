import Link from "next/link";
import { Suspense } from "react";

import { classStyle } from "@/components/character/Banner";
import type { LookupView } from "@/lib/blizzard";
import { formatDate } from "@/lib/format";
import { classByToken, classIconUrl } from "@/lib/gamenames";
import { LISTED_WORDS, listedHref, listedKey, type ListedProfile } from "@/lib/listed";
import type { ListedCard } from "@/lib/roster";

import styles from "./roster.module.css";

const field = (view: LookupView, key: string): string | null => view.fields.find((f) => f.key === key)?.value ?? null;

/** The class as Blizzard names it, with the site's colour and icon for it. */
function classOf(profile: ListedProfile | null, region: string) {
  if (profile?.status !== "ok") return null;
  const found = classByToken(field(profile.view, "class"));
  return found ? { token: found.token, name: found.name, icon: classIconUrl(found.token, region) } : null;
}

/** What a card says about the character: Blizzard's public profile, or why there is none. */
export function ListedBody({ profile, region = "us" }: { profile: ListedProfile | null; region?: string }) {
  if (profile === null) return null;
  if (profile.status !== "ok") {
    return (
      <p className="muted" data-testid="listed-note" data-status={profile.status}>
        {LISTED_WORDS[profile.status]}
      </p>
    );
  }
  const { view } = profile;
  const cls = classOf(profile, region);
  const facts: [string, string | null][] = [
    ["level", field(view, "level")],
    ["class", field(view, "class")],
    ["race", field(view, "race")],
    ["guild", field(view, "guild")],
  ];
  return (
    <div data-testid="listed-profile">
      <div className={styles.listedTop}>
        {view.portrait ? (
          // Plain <img>: the browser loads Blizzard's portrait from its render host, as the CSP allows.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={view.portrait} alt="" width={64} height={64} loading="lazy" referrerPolicy="no-referrer" data-testid="listed-portrait" />
        ) : null}
        <dl className={styles.listedFacts}>
          {facts.map(([key, value]) => (
            <div key={key}>
              <dt>{key.charAt(0).toUpperCase() + key.slice(1)}</dt>
              <dd data-testid={`listed-${key}`}>
                {key === "class" && cls?.icon ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={cls.icon} alt="" width={20} height={20} loading="lazy" referrerPolicy="no-referrer" data-testid="listed-class-icon" className={styles.classIcon} />
                ) : null}
                {value ?? "—"}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="small muted" data-testid="listed-fetched">
        From Blizzard, fetched <time dateTime={view.fetchedAt}>{formatDate(view.fetchedAt)}</time>
      </p>
    </div>
  );
}

/** Whether the character's own page has anything to show, and what to call the way in. */
function wayIn(profile: ListedProfile | null): { name: boolean; more: string | null } {
  if (profile === null || profile.status === "skipped") return { name: true, more: "Open this character" };
  switch (profile.status) {
    case "ok":
      return { name: true, more: profile.view.items?.length ? "See gear and readiness" : null };
    // Its page would say only what the card says.
    case "not-found":
    case "invalid":
    case "not-configured":
      return { name: false, more: null };
    default:
      // Busy or unreachable: the name tries again; no promise of gear.
      return { name: true, more: null };
  }
}

type Heading = "h1" | "h2" | "h3";

function Shell({
  card,
  profile,
  loading = false,
  heading: Name = "h2",
}: {
  card: ListedCard;
  profile: ListedProfile | null;
  loading?: boolean;
  heading?: Heading;
}) {
  const cls = classOf(profile, card.region);
  const way = wayIn(profile);
  return (
    <li className={`panel ${styles.card}`} style={classStyle(cls?.token ?? null)} data-testid="roster-listed">
      <Name className={styles.name}>{way.name ? <Link href={listedHref(card)}>{card.name}</Link> : card.name}</Name>
      <p className="muted">{card.region.toUpperCase()}</p>
      {loading ? (
        <p className="muted" data-testid="listed-loading">
          Asking Blizzard…
        </p>
      ) : (
        <ListedBody profile={profile} region={card.region} />
      )}
      {way.more && !loading ? (
        <p className="small">
          <Link href={listedHref(card)}>{way.more}</Link>
        </p>
      ) : null}
    </li>
  );
}

async function Answer({ card, answer, heading }: { card: ListedCard; answer: Promise<ListedProfile>; heading?: Heading }) {
  return <Shell card={card} profile={await answer} heading={heading} />;
}

/**
 * One listed character. The card's name shows at once; Blizzard's answer
 * fills in when it comes, so a slow one holds nothing else up.
 */
export function ListedCardView({
  card,
  answers,
  heading,
}: {
  card: ListedCard;
  answers?: Map<string, Promise<ListedProfile>>;
  heading?: Heading;
}) {
  const answer = answers?.get(listedKey(card));
  if (!answer) return <Shell card={card} profile={null} heading={heading} />;
  return (
    <Suspense fallback={<Shell card={card} profile={null} loading heading={heading} />}>
      <Answer card={card} answer={answer} heading={heading} />
    </Suspense>
  );
}
