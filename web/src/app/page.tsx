import Link from "next/link";

import { dataSource, demoSummaries } from "@/lib/data";
import { SITE_NAME } from "@/lib/site";

export default function HomePage() {
  const demo = dataSource().mode === "demo";
  const sample = demo ? demoSummaries().find((m) => m.status === "final") : undefined;
  return (
    <div className="landing">
      <section className="hero art-hero">
        {/* eslint-disable-next-line @next/next/no-img-element -- the owner's own picture, one file as made */}
        <img src="/art/warlock-voidwalker.webp" alt="" width={1600} height={893} />
        <div className="hero-band">
          <p className="eyebrow">For battleground regulars and twinks</p>
          <h1>Every battleground you play, recapped automatically.</h1>
          <p className="lead">
            {SITE_NAME} reads the combat log the game already writes on your computer, cuts out
            each match, and puts the recap on this site moments after the scoreboard: your damage,
            healing, killing blows and deaths, who killed you and with what, and your running record
            against every class and rival.
          </p>
          <div className="cta-row">
            {sample ? (
              <Link className="button" href={`/r/${sample.match_id}`}>
                See a sample recap
              </Link>
            ) : null}
            <Link className="button button-ghost" href="/me">
              My matches
            </Link>
          </div>
        </div>
      </section>

      <section className="panel" aria-labelledby="how">
        <h2 id="how">How to connect it</h2>
        <ol className="steps">
          <li>
            <strong>Get an invite.</strong> The site is open to a small group of invited players
            for now.
          </li>
          <li>
            <strong>Run the companion.</strong> It runs in the background on the computer you play
            on, and needs no setup inside the game.
          </li>
          <li>
            <strong>Turn on combat logging</strong> in the game, then sign the companion in with
            your invite code and pick what it may send.
          </li>
          <li>
            <strong>Play.</strong> After each battleground a recap appears here, first marked
            provisional and then final once the game has written the whole match to disk.
          </li>
        </ol>
      </section>

      <div className="grid-3">
        <section className="panel">
          <h2>Only a summary leaves your computer</h2>
          <p className="muted">
            The companion reads the log on your machine and sends a few kilobytes per match, never
            the log itself. Nothing is sent until you choose what may be.
          </p>
        </section>
        <section className="panel">
          <h2>Rivals stay private</h2>
          <p className="muted">
            Opponent names are shown only to you. A shared recap shows your own figures and
            class-level counts, nothing about another player by name.
          </p>
        </section>
        <section className="panel">
          <h2>Nothing changes in your game</h2>
          <p className="muted">
            The site never writes to your computer. The game itself is never touched.
          </p>
        </section>
      </div>
    </div>
  );
}
