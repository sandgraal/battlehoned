"use client";

import { useState } from "react";

import { CopyCommand } from "@/components/addons/CopyCommand";
import { CopyButton } from "@/components/character/CopyButton";
import { ShellSwitch } from "@/components/shell/ShellSwitch";
import type { CompanionSite } from "@/lib/companion";
import { commandForms } from "@/lib/shellquote";

/**
 * The commands run from a copy of the source: `wowlab sync` is newer than the
 * 0.6.0 release. Drop `uv run`, and the clone step, once a release has it.
 */
const RUN = ["uv", "run", "wowlab"];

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

/** The steps from a signed-in page to a claimed character; `code` once made. */
export function LoginSteps({ site, code }: { site: CompanionSite; code: string | null }) {
  return (
    <ol data-testid="connect-steps">
      <li>
        Get wowlab (needs git and <a href="https://docs.astral.sh/uv/">uv</a>). The <code>wowlab sync</code> commands
        are newer than release 0.6.0, so run them from a copy of the source. Run everything below in that folder.
        <Command words={["git", "clone", "https://github.com/sandgraal/wowlab"]} label="Download wowlab" />
        <Command words={["cd", "wowlab"]} label="Go into its folder" />
      </li>
      <li>
        With the game closed, install the lab-addon. Then start the game, log in on your character, and log out or
        type <code>/reload</code>, so the addon writes its record.
        <Command words={[...RUN, "addon", "install", "lab"]} label="Install the lab-addon" />
        If wowlab says it found several game folders, add <code>--flavor=</code> and the folder name it lists, here and
        to the <code>sync scopes</code> command below.
      </li>
      <li>
        Tell wowlab where to send. Both values are public.
        <Command
          words={[...RUN, "sync", "config", `--url=${site.url}`, `--key=${site.key}`]}
          label="Name the site"
        />
      </li>
      <li>
        {code === null ? (
          <>
            Log this computer in. Make a login code above first; this command asks for it, without showing what you
            type.
            <Command words={[...RUN, "sync", "login"]} label="Log this computer in" />
          </>
        ) : (
          <>
            Log this computer in with your code.
            <Command words={[...RUN, "sync", "login", code]} label="Log this computer in" />
          </>
        )}
      </li>
      <li>
        Choose what may be sent for your character: replace <code>NAME</code> with its folder name (wowlab lists the
        folders when the name is wrong; with several account folders it also asks for <code>--account=</code>).{" "}
        <code>gear_talents</code> is level, class, items, enchants, gems and talents;{" "}
        <code>matches</code> is your match figures, results, who killed you and your record against opponents.
        <Command
          words={[...RUN, "sync", "scopes", "--character=NAME", "--on=gear_talents", "--on=matches"]}
          label="Opt a character in"
        />
      </li>
      <li>
        Send. The first time, wowlab prints everything it would send and asks; nothing goes until you say yes. This is
        the step that adds your character to the site: the steps above send none of it.
        <Command words={[...RUN, "sync"]} label="Send" />
      </li>
      <li>
        Reload this page. A character Blizzard listed reads &ldquo;claimed&rdquo; once one with the same name and
        region has been sent.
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
      <p>The wowlab program on your computer sends your character to this site. It logs in with a one-time code.</p>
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
            Make a login code
          </button>
        </p>
      ) : (
        <p data-testid="login-code">
          Your code, shown only now. It works once, for one day: <code className="mono">{code}</code>{" "}
          <CopyButton text={code} label="Copy the code" />
        </p>
      )}
      {failed === null ? null : <p role="alert">{failed}</p>}
      <LoginSteps site={site} code={code} />
    </div>
  );
}
