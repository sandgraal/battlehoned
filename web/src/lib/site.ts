/**
 * The site's name and its addresses: the one place in the code that holds them
 * (M30-15, ADR-0050). The name may contain neither "WoW" nor "Warcraft"
 * (Blizzard's API terms); tests/unit/site.test.ts holds it to that.
 *
 * `SITE_HOST` is where the site lives once the domain is attached. Nothing
 * here decides where a page is served from: `lib/origin.ts` does that, from
 * the environment, so a deployment answers on whichever address it has.
 * `OLD_HOSTS` are the addresses the site answered on before, which stay
 * reachable and send page visitors to `SITE_HOST` when `lib/oldhost.ts` is
 * switched on. The Python side holds the same host in `OFFICIAL_WEB`
 * (`battlehoned/sync.py`); tests/repo/test_site_address.py keeps the two equal.
 */
export const SITE_NAME = "Battlehoned";
export const SITE_HOST = "battlehoned.com";
export const SITE_ADDRESS = `https://${SITE_HOST}`;
export const OLD_HOSTS: readonly string[] = ["wowlab-peach.vercel.app"];

/** One line for link previews and search: what the site is for. */
export const SITE_DESCRIPTION =
  "How your characters are doing, and what makes them stronger next: your gear against the best for your level, your keys and macros, and backups of your settings.";

/** The project's repository, for the links a player or a contributor follows. */
export const REPO = "sandgraal/battlehoned";
export const REPO_URL = `https://github.com/${REPO}`;
