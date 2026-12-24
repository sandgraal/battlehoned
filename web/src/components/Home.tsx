import Link from "next/link";

import { HomeIcon, type HomeIconName } from "@/components/HomeIcon";
import { dataSource, demoSummaries } from "@/lib/data";
import { SITE_NAME } from "@/lib/site";

/** The three things the site leads with: icon, title, what it gives, and what it needs. */
const LEADS: [HomeIconName, string, string, string][] = [
  [
    "record",
    "How your gear compares",
    "Each character, slot by slot, set against the best gear for the next of levels 19, 29, 39, 49 and 59, with what to chase next. A level 24 character is compared with the level 29 list; level 60 with 59.",
    "Sign-in alone shows your characters and their gear, and the comparison wherever the site has a list.",
  ],
  [
    "log",
    "Keys and macros",
    "Every key and macro in one place, with checks on your macros and the macros on no action bar.",
    "Needs the app on your computer, which reads them from your game folder.",
  ],
  [
    "shield",
    "Backups of your game settings",
    "Keep a copy of your settings and put them back when something breaks.",
    "Needs the app on your computer, which makes and restores the backups.",
  ],
];

/** Icon, title, words, and where the step is done. */
type Step = [HomeIconName, string, string, { href: string; words: string }?];

const STEPS: Step[] = [
  ["invite", "Sign in", "Sign in with Battle.net and your characters appear. Nothing to install.", { href: "/api/auth/bnet/start", words: "Sign in" }],
  ["companion", "Add the app", "Optional. It runs in the background on the computer you play on and adds your keys, macros, backups, matches and history.", { href: "/me#setup", words: "Set up your computer" }],
  ["play", "Play", "Your history builds up as you play, and each battleground gets a recap: first a quick one, then the final once the whole match is saved."],
];

function Point({ icon, title, text }: { icon: HomeIconName; title: string; text: string }) {
  return (
    <li>
      <HomeIcon name={icon} />
      <div>
        <h3>{title}</h3>
        <p className="muted">{text}</p>
      </div>
    </li>
  );
}

/** The steps, a finished one saying so instead of asking again. */
function steps(visitor: Visitor | null): Step[] {
  if (!visitor) return STEPS;
  const done: Partial<Record<HomeIconName, Step>> = {
    invite: ["invite", "Sign in", "Done: you are signed in.", { href: "/characters", words: "My characters" }],
    ...(visitor.connected
      ? { companion: ["companion", "Add the app", "Done: your computer is connected."] as Step }
      : {}),
  };
  return STEPS.map((step) => done[step[0]] ?? step);
}

/** What the page knows of a signed-in visitor; null for one who is not. */
export interface Visitor {
  /** A connected computer of theirs has sent something. */
  connected: boolean;
}

/**
 * The home page. A signed-in player gets the same page, without being asked
 * to do what they have done (M31-16).
 */
export function Home({ visitor }: { visitor: Visitor | null }) {
  const demo = dataSource().mode === "demo";
  const sample = demo ? demoSummaries().find((m) => m.status === "final") : undefined;
  return (
    <div className="landing">
      <section className="hero art-hero">
        {/* eslint-disable-next-line @next/next/no-img-element -- the owner's own picture, one file as made */}
        <img
          src="/art/rune-gateway.webp"
          alt="A torch-lit gateway carved with runes, opening onto jagged peaks under several moons"
          width={1600}
          height={894}
        />
        <div className="hero-band">
          <p className="eyebrow">For your whole adventure in Forever</p>
          <h1>See how your character is doing, and what makes it stronger next.</h1>
          <p className="lead">{SITE_NAME} compares your gear with the best for the next big level (19, 29, 39, 49 or 59) where the site has a list, helps with your keys and macros, and backs up your game settings.</p>
          <div className="cta-row">
            {visitor ? (
              <Link className="button" href="/characters" data-testid="home-characters">
                My characters
              </Link>
            ) : (
              <a className="button" href="/api/auth/bnet/start" data-testid="home-signin">
                Sign in with Battle.net
              </a>
            )}
          </div>
          {visitor ? (
            <p className="small" data-testid="home-signed-in">
              You are signed in.{" "}
              {visitor.connected
                ? "Your computer is connected too."
                : "Keys, macros, backups and match recaps need the app on your computer."}
            </p>
          ) : (
            <p className="small" data-testid="home-signin-gives">
              Signing in alone shows your characters from Blizzard (portrait, level, class, guild and gear) and
              the gear comparison wherever the site has a list. Keys, macros, backups and match recaps need the app on
              your computer. Anyone can sign in.
            </p>
          )}
        </div>
      </section>

      <section className="panel" aria-labelledby="leads">
        <h2 id="leads">What it does for you</h2>
        <ul className="step-cards" data-testid="home-leads">
          {LEADS.map(([icon, title, gives, needs]) => (
            <li key={title}>
              <HomeIcon name={icon} />
              <h3>{title}</h3>
              <p className="muted">{gives}</p>
              <p className="small" data-testid="home-needs">
                {needs}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel" aria-labelledby="how">
        <h2 id="how">How to connect it</h2>
        <ol className="step-cards">
          {steps(visitor).map(([icon, title, text, link]) => (
            <li key={title}>
              <HomeIcon name={icon} />
              <h3>{title}</h3>
              <p className="muted">{text}</p>
              {link ? (
                <p>
                  <Link href={link.href}>{link.words}</Link>
                </p>
              ) : null}
            </li>
          ))}
        </ol>
        {sample ? (
          <p>
            <Link href={`/r/${sample.match_id}`}>See a sample match recap</Link>
          </p>
        ) : null}
      </section>

      <section className="panel feature" aria-label="Privacy">
        {/* eslint-disable-next-line @next/next/no-img-element -- the owner's own picture */}
        <img
          src="/art/frozen-fortresses.webp"
          alt="Iron fortresses in an icy kingdom, guarded by dragon statues under a swirling sky"
          width={1200}
          height={670}
          loading="lazy"
        />
        <ul className="points">
          <Point
            icon="summary"
            title="Only a summary leaves your computer"
            text="A few kilobytes per match, never the log itself. Nothing is sent until you choose."
          />
          <Point
            icon="lock"
            title="Rivals stay private"
            text="Only you see opponent names. A shared recap shows your figures and class counts."
          />
        </ul>
      </section>

      <section className="panel feature feature-flip" aria-label="Your game and your record">
        {/* eslint-disable-next-line @next/next/no-img-element -- the owner's own picture */}
        <img
          src="/art/cliff-citadel.webp"
          alt="A dark citadel on a lava-streaked cliff beneath a ringed planet"
          width={1200}
          height={670}
          loading="lazy"
        />
        <ul className="points">
          <Point
            icon="shield"
            title="You stay in control"
            text="The website never writes to your computer. The companion you run applies what you choose here; a change to your game folder is backed up first and can be undone."
          />
          <Point icon="record" title="Matches come next" text="With the app, each battleground gets a recap, and your record builds up against every class and rival." />
        </ul>
      </section>
    </div>
  );
}
