import Link from "next/link";

import { HomeIcon, type HomeIconName } from "@/components/HomeIcon";
import { dataSource, demoSummaries } from "@/lib/data";
import { SITE_NAME } from "@/lib/site";

const IN_A_RECAP: [HomeIconName, string][] = [
  ["damage", "Damage"],
  ["healing", "Healing"],
  ["blows", "Killing blows"],
  ["deaths", "Deaths"],
  ["killer", "Who killed you, and with what"],
  ["record", "Your record against every class and rival"],
];

/** Icon, title, words, and where the step is done. */
const STEPS: [HomeIconName, string, string, { href: string; words: string }?][] = [
  ["invite", "Sign in", "Sign in with Battle.net and your characters appear. Nothing to install.", { href: "/api/auth/bnet/start", words: "Sign in" }],
  ["companion", "Add the companion", "Optional. It runs in the background where you play and adds your matches, history, talents and backups.", { href: "/me#setup", words: "Set up your computer" }],
  ["play", "Play", "A recap appears after each battleground, provisional at first, then final once the whole match is on disk."],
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

export default function HomePage() {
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
          <p className="eyebrow">For battleground regulars and twinks</p>
          <h1>Every battleground you play, recapped automatically.</h1>
          <p className="lead">{SITE_NAME} turns the game&apos;s own combat log into a recap, moments after the scoreboard.</p>
          <ul className="chips" aria-label="In every recap">
            {IN_A_RECAP.map(([icon, words]) => (
              <li key={words}>
                <HomeIcon name={icon} />
                {words}
              </li>
            ))}
          </ul>
          <div className="cta-row">
            <a className="button" href="/api/auth/bnet/start" data-testid="home-signin">
              Sign in with Battle.net
            </a>
            {sample ? (
              <Link className="button button-ghost" href={`/r/${sample.match_id}`}>
                See a sample recap
              </Link>
            ) : null}
          </div>
          <p className="small" data-testid="home-signin-gives">
            At sign-in you get your characters from Blizzard: portrait, level, class, guild and gear, with
            readiness for the classes the site covers so far, with more on the way. The companion adds your match recaps and history. Anyone can sign in.
          </p>
        </div>
      </section>

      <section className="panel" aria-labelledby="how">
        <h2 id="how">How to connect it</h2>
        <ol className="step-cards">
          {STEPS.map(([icon, title, text, link]) => (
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
      </section>

      <section className="panel feature" aria-label="Privacy">
        {/* eslint-disable-next-line @next/next/no-img-element -- the owner's own picture */}
        <img
          src="/art/frozen-fortresses.webp"
          alt="Iron fortresses in a frozen kingdom, guarded by dragon statues under a swirling sky"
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
          <Point icon="record" title="Your record builds up" text="Match after match, against every class and rival." />
        </ul>
      </section>
    </div>
  );
}
