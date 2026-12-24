"use client";

import { useEffect, useState, type ReactNode } from "react";

import { ConnectStatus, lookAtComputers, useConnectionWatch } from "@/components/account/ConnectWatch";
import { CopyCommand } from "@/components/addons/CopyCommand";
import { CopyButton } from "@/components/character/CopyButton";
import { ShellSwitch, useShell } from "@/components/shell/ShellSwitch";
import type { CompanionSite } from "@/lib/companion";
import type { Connection } from "@/lib/connection";
import { OLD_HOSTS, SITE_HOST } from "@/lib/site";
import { setupLine, setupWeb } from "@/lib/setupline";
import { setupCommand } from "@/lib/setupcommand";

/**
 * The steps from a signed-in page to a connected computer: close the game,
 * open a terminal, paste one line, play (M30-03). The one line holds the
 * site's address, its public key and the login code (M28-10); `battlehoned setup`
 * names the site and asks before it sends anything.
 */
export function SetupSteps({
  site,
  code,
  web,
  button = null,
  status = null,
}: {
  site: CompanionSite;
  code: string | null;
  /**
   * This web app's own origin: the browser's, where the code was made (the new address, on an old page).
   * Left out, it is read from the browser after the page has mounted, so the server and the browser
   * draw the same first page (the official words) and the browser then switches.
   */
  web?: string | null;
  /** The button that makes the line, shown until there is one. */
  button?: ReactNode;
  /** The page's own look at whether the computer has connected. */
  status?: ReactNode;
}) {
  const shell = useShell();
  const [seen, setSeen] = useState<string | null>(null);
  useEffect(() => {
    setSeen(setupWeb(window.location.origin, process.env.NEXT_PUBLIC_SITE_URL));
  }, []);
  const origin = web === undefined ? seen : web;
  // The program's own questions differ: for the official site it names battlehoned.com and never prints
  // the "Open the site" line; for another address it names the database and prints it (battlehoned sync setup).
  const official = origin === null || [SITE_HOST, ...OLD_HOSTS].includes(URL.canParse(origin) ? new URL(origin).hostname : "");
  const windows = shell === "powershell";
  const line = code === null ? null : setupLine(site, code, origin);
  const posix = line === null ? null : setupCommand("posix", line);
  const powershell = line === null ? null : setupCommand("powershell", line);
  return (
    <ol data-testid="connect-steps">
      <li data-testid="connect-close">
        <strong>Close World of Warcraft.</strong> The setup puts an addon in the game&rsquo;s folder, and it cannot
        while the game is open.
      </li>
      <li data-testid="connect-terminal">
        <strong>Open a terminal.</strong> It is a window where you paste one line.
        <ShellSwitch legend="Your computer" />
        {windows ? (
          <p data-testid="terminal-windows">
            Click the Start button, type <code>PowerShell</code> and press Enter. A blue window opens with a line that
            starts with <code>PS</code>. You do not need to run it as administrator.
          </p>
        ) : (
          <p data-testid="terminal-posix">
            On a Mac, press Command and Space, type <code>Terminal</code> and press Return. A window opens with a line
            of text that ends in <code>%</code> or <code>$</code>. On Linux, open any terminal.
          </p>
        )}
      </li>
      <li data-testid="setup-line">
        <strong>Make your setup line and paste it.</strong>
        {posix === null || powershell === null || line === null ? (
          <>
            {" "}
            Press the button. The line is made for you, works once, for one day, and is shown only on this page.
            <div>{button}</div>
          </>
        ) : (
          <>
            {" "}
            It works once, for one day, and is shown only now. Make this line yourself and don&rsquo;t share it.
            Someone who gives you theirs would connect your computer to their account. If you set up before and the
            companion is running, quit it from its icon first.
            <CopyCommand command={posix} powershell={powershell} label="Set up this computer" button="Copy the line" />
            {windows ? (
              <>Click in the PowerShell window, press Ctrl and V (or right-click), then press Enter.</>
            ) : (
              <>Click in the terminal window, press Command and V (Ctrl and Shift and V on Linux), then press Return.</>
            )}
            {status}
          </>
        )}
      </li>
      <li data-testid="connect-see">
        <strong>Answer its questions.</strong> The first time, words scroll by for a minute or two while it gets what it
        needs. Then battlehoned asks, one at a time, in plain words:
        <ul>
          <li>which game version to set up, if you have more than one (type its number or its name, not y);</li>
          <li>whether to put the addon in the game, and whether to connect to this site;</li>
          <li>which of your characters to send (one yes covers all it lists);</li>
          <li>whether to download the game&rsquo;s item data, and whether to send;</li>
          <li>whether to start the companion now and each time you log in.</li>
        </ul>
        Each question shows what Enter does, for example &ldquo;(y or n; Enter for yes)&rdquo;. Type{" "}
        <code>y</code> or <code>n</code>, or press Enter for the answer it names. Enter is yes for most questions, but
        the one that really sends, &ldquo;Send this to battlehoned.com &hellip;?&rdquo; (or, for characters you have
        not played yet, &ldquo;Allow battlehoned to send these to battlehoned.com &hellip; once you have played?&rdquo;),
        is no unless you type{" "}
        <code>y</code>. Say yes to the companion: it is what brings your later matches and gear by itself. You are done
        when your prompt is back. If it ends with &ldquo;There is no character to send yet&rdquo;, play a character for a
        few minutes, log out, close the game and run <code>battlehoned setup</code> again.
        {official ? (
          <p data-testid="setup-host">
            It asks &ldquo;Connect this computer to battlehoned.com?&rdquo;. Check the name, then press Enter. If it says
            the address is not the official site, press Enter (no) and make a new line here. A line of its own, &ldquo;Where
            the site keeps its data&rdquo;, shows a <code>supabase.co</code> name (here{" "}
            <code>{new URL(site.url).hostname}</code>), where the site keeps its data. The same name can also stand
            inside a question, for example &ldquo;Send this to battlehoned.com (data kept at &hellip;supabase.co)?&rdquo;:
            that is expected.
          </p>
        ) : (
          <p data-testid="setup-host">
            Before you say yes to connecting, look at this page&rsquo;s address bar, then at the line in the terminal
            that says <code>&quot;Open the site&quot; will open:</code>. The two should show the same address; if they
            do not, answer <code>n</code>. The question itself names the site&rsquo;s database address, a{" "}
            <code>supabase.co</code> name (here <code>{new URL(site.url).hostname}</code>): that is expected.
          </p>
        )}
        <details data-testid="setup-prompt">
          <summary>Keep the line out of your terminal&rsquo;s history</summary>
          Once battlehoned is installed, run <code>battlehoned setup</code> with nothing after it and paste the line when it asks.
          What you paste is not shown.
          {line === null ? null : (
            <p>
              <CopyButton text={line} label="Copy the setup line alone" testId="copy-line-alone" />
            </p>
          )}
        </details>
        <p data-testid="setup-help">
          <strong>If you see red text or an error:</strong> check your internet connection, quit the companion from its
          icon in the menu bar or the tray (a running program cannot be replaced, so this matters most on Windows),
          reload this page, make a new line and paste it again.
        </p>
      </li>
      <li data-testid="connect-combatlog">
        <strong>Play.</strong> Start the game and log in on your character. In the open world the addon turns the combat
        log on by itself after a few seconds and says so in chat; do not type <code>/combatlog</code> then, because it
        is a switch and would turn the log off. If no line appears, type <code>/combatlog</code> once and check that the
        game says combat is being logged. Fight something, then log out and close the game.
      </li>
    </ol>
  );
}

const TOO_MANY =
  "You have five unused login codes, the most allowed. Each stops working a day after it was made; use one you kept, or try again later.";

export function LoginCode({ site }: { site: CompanionSite | null }) {
  const [code, setCode] = useState<string | null>(null);
  const [before, setBefore] = useState<Connection | null>(null);
  const [started, setStarted] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const state = useConnectionWatch(before, started);

  if (site === null) {
    return (
      <p data-testid="connect-unavailable">
        This copy of the site is not set up with an address and key that battlehoned accepts, so a computer cannot be
        connected to it.
      </p>
    );
  }

  async function make() {
    setBusy(true);
    setFailed(null);
    try {
      // What is there now, so that a computer that was already connected is
      // not taken for the new one. Asked before the code exists.
      const seen = await lookAtComputers();
      const res = await fetch("/api/account/login-code", {
        method: "POST",
        cache: "no-store",
      });
      if (res.ok) {
        const body = (await res.json()) as { code?: unknown };
        if (typeof body.code === "string") {
          setBefore(seen.kind === "ok" ? seen.connection : null);
          setStarted(Date.now());
          setCode(body.code);
          setBusy(false);
          return;
        }
      }
      setFailed(
        res.status === 429
          ? TOO_MANY
          : res.status === 401
            ? "You are signed out, so no code was made. Reload this page, and sign in again if it asks."
            : "No code could be made. Try again in a minute.",
      );
    } catch {
      setFailed("No code could be made. Check your connection and try again.");
    }
    setBusy(false);
  }

  const button = (
    <button type="button" className="button" data-testid="make-code" disabled={busy} onClick={() => void make()}>
      Make my setup line
    </button>
  );
  return (
    <div data-testid="connect">
      <p>Three things: press the button, paste one line, play.</p>
      {failed === null ? null : <p role="alert">{failed}</p>}
      <SetupSteps
        site={site}
        code={code}
        button={button}
        status={
          code === null ? null : (
            <>
              <ConnectStatus state={state} />
              {state === "expired" ? button : null}
            </>
          )
        }
      />
    </div>
  );
}
