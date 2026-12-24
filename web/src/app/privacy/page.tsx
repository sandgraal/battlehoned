import type { Metadata } from "next";

import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <article className="prose" data-testid="privacy">
      <h1>Privacy</h1>
      <p className="lead">
        {SITE_NAME} keeps as little as it can, shows other players by name only to you, and
        deletes your data when you ask.
      </p>

      <h2>What the site keeps</h2>
      <ul>
        <li>
          <strong>Match summaries you chose to send:</strong> the result, map, length, your own
          damage, healing, killing blows and deaths, who killed you and with what, and your record
          against each opponent and class. Never the combat log itself.
        </li>
        <li>
          <strong>Your characters</strong> and, if you chose to send them, their gear, talents,
          key binds and macros.
        </li>
        <li>
          <strong>Your sign-in:</strong> the account id and character list your sign-in returns.
          Never a password or an email address.
        </li>
      </ul>

      <h2>What it never keeps</h2>
      <p>
        Raw combat logs, your game folder paths, account folders, passwords, or any notes and
        ratings you keep about other players in the game.
      </p>

      <h2>Who sees what</h2>
      <ul>
        <li>
          <strong>Your history and opponent record</strong> are visible only to you.
        </li>
        <li>
          <strong>A shared recap link</strong> shows your own figures and counts by class only. It
          never names another player.
        </li>
        <li>
          <strong>A story link</strong> from a character&apos;s timeline carries what you ticked
          inside the link itself. The site stores nothing for it, so it cannot be withdrawn.
        </li>
        <li>There is no page for someone who has not signed up, and no list of players.</li>
      </ul>

      <h2>Data from Blizzard</h2>
      <p>
        Character data looked up from Blizzard is cached for at most 30 days, and each value shows
        when it was fetched.
      </p>

      <h2>Cookies and analytics</h2>
      <p>
        The site sets no tracking cookies and runs no analytics or advertising scripts. The
        hosting provider keeps its standard server logs.
      </p>
      <p>
        When you sign in, you stay signed in on this browser for 30 days, then you sign in again.
        Two cookies do that: <code>__Host-wl_access</code> shows the site it is you, and{" "}
        <code>__Host-wl_refresh</code> renews it while you use the site. Scripts on the page cannot read
        either one. <strong>Sign out</strong> on My account ends the sign-in at once and removes
        both. A third cookie, <code>wl_bnet_oauth</code>, lasts ten minutes at most, while you
        sign in at Battle.net.
      </p>

      <h2>Deleting your data</h2>
      <p>
        You can delete any recap, or your whole account. Deleting your account, or unlinking your
        Battle.net account, removes your data within one day.
      </p>

      <h2>Children</h2>
      <p>The site is not offered to children under 13.</p>

      <h2>Money</h2>
      <p>The site is free. It has no paid tiers, paid features or donation requests.</p>
    </article>
  );
}
