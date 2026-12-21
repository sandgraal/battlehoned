"use client";

import { WOWLAB } from "@/lib/command";
import { useState } from "react";

import { CopyCommand } from "@/components/addons/CopyCommand";
import { CopyButton } from "@/components/character/CopyButton";
import { ShellSwitch } from "@/components/shell/ShellSwitch";
import type { CompanionSite } from "@/lib/companion";
import { setupLine } from "@/lib/setupline";
import { commandForms } from "@/lib/shellquote";

/**
 * The commands run from a copy of the source: `wowlab sync` is newer than the
 * 0.6.0 release. Drop `uv run`, and the clone step, once a release has it.
 */
const RUN = [...WOWLAB];

function Command({ words, label }: { words: string[]; label: string }) {
  const { posix, powershell } = commandForms(words);
  return (
    <CopyCommand
      command={posix.refused ? posix.shown : posix.text}
      refused={posix.refused}
      powershell={powershell.refused ? powershell.shown : powershell.text}
      powershellRefused={powershell.refused}
      label={label}
    />
  );
}

/**
 * The steps from a signed-in page to a claimed character. The one command
 * holds the site's address, its public key and the login code (M28-10);
 * wowlab names the site and asks before it sends anything.
 */
export function SetupSteps({
  site,
  code,
  web = typeof window === "undefined" ? null : window.location.origin,
}: {
  site: CompanionSite;
  code: string | null;
  /** This web app's own origin: the browser's, where the code was made. */
  web?: string | null;
}) {
  const line = code === null ? null : setupLine(site, code, web);
  return (
    <ol data-testid="connect-steps">
      <li>
        Get wowlab (needs git and <a href="https://docs.astral.sh/uv/">uv</a>). The <code>wowlab sync</code> commands
        are newer than release 0.6.0, so run them from a copy of the source. Run everything below in that folder.
        <Command words={["git", "clone", "https://github.com/sandgraal/wowlab"]} label="Download wowlab" />
        <Command words={["cd", "wowlab"]} label="Go into its folder" />
      </li>
      <li>
        With the game closed, install the lab-addon.
        <Command words={[...RUN, "addon", "install", "lab"]} label="Install the lab-addon" />
        If wowlab says it found several game folders, add <code>--flavor=</code> and the folder name it lists.
      </li>
      <li data-testid="connect-combatlog">
        Get your character into the combat log, which is where wowlab reads its realm. Start the game and log in on
        your character. In the open world the lab-addon turns combat logging on by itself after a few seconds; wait
        for its chat line, <code>WowLab: combat log on (open world).</code>, or one saying the log was already on. With
        either, do not type <code>/combatlog</code>: it is a toggle and would turn the log off. If neither appears,
        type <code>/combatlog</code> and check that the game answers that combat is being logged. Then fight something
        (any creature will do), and after the fight log out and close the game.
      </li>
      <li data-testid="setup-line">
        {line === null ? (
          "Press the button above to get your setup command, then paste it here."
        ) : (
          <>
            Paste this one command. It works once, for one day, and is shown only now. Do not send it to anyone.
            <Command words={[...RUN, "sync", "setup", line]} label="Set up this computer" />
            <span data-testid="setup-prompt">
              To keep it out of your terminal&rsquo;s history, run <code>uv run wowlab sync setup</code> with nothing
              after it instead, and paste the line when it asks. What you paste is not shown.{" "}
              <CopyButton text={line} label="Copy the line" />
            </span>{" "}
          </>
        )}{" "}
        wowlab first asks whether to connect to <code data-testid="setup-host">{new URL(site.url).hostname}</code>
        , where this site keeps your data: type <code>y</code> only if it names exactly that. It then asks which of your
        characters to send, shows a summary, and asks again before anything about them leaves your computer.
      </li>
      <li>
        Reload this page. A character Blizzard listed reads &ldquo;claimed&rdquo; once one with the same name and
        region has been sent. To add another character later, run <code>uv run wowlab sync setup</code> with nothing
        after it.
      </li>
    </ol>
  );
}

const TOO_MANY =
  "You have five unused login codes, the most allowed. Each stops working a day after it was made; use one you kept, or try again later.";

export function LoginCode({ site }: { site: CompanionSite | null }) {
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  if (site === null) {
    return (
      <p data-testid="connect-unavailable">
        This copy of the site is not set up with an address and key that wowlab accepts, so a computer cannot be
        connected to it.
      </p>
    );
  }

  async function make() {
    setBusy(true);
    setFailed(null);
    try {
      const res = await fetch("/api/account/login-code", { method: "POST", cache: "no-store" });
      if (res.ok) {
        const body = (await res.json()) as { code?: unknown };
        if (typeof body.code === "string") {
          setCode(body.code);
          setBusy(false);
          return;
        }
      }
      setFailed(
        res.status === 429
          ? TOO_MANY
          : res.status === 401
            ? "Your sign-in expired, so no code was made. Reload this page and sign in again."
            : "No code could be made. Try again in a minute.",
      );
    } catch {
      setFailed("No code could be made. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <div data-testid="connect">
      <p>The wowlab program on your computer sends your character to this site. One command sets it up.</p>
      <ShellSwitch />
      {code === null ? (
        <p>
          <button
            type="button"
            className="button"
            data-testid="make-code"
            disabled={busy}
            onClick={() => void make()}
          >
            Make my setup command
          </button>
        </p>
      ) : (
        <p data-testid="login-code">Your setup command is ready, in step 4 below.</p>
      )}
      {failed === null ? null : <p role="alert">{failed}</p>}
      <SetupSteps site={site} code={code} />
    </div>
  );
}
