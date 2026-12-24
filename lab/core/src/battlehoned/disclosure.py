"""disclosure: "What leaves your machine", said once (M16-07).

`docs/LAB_PLAN.md` §18.1 item 2. The one statement of what battlehoned sends over
the network. Its text lives here and nowhere else: `doctor`'s first-run
intro prints `lines()`, and docs/NETWORK.md carries `render_markdown()`
between the `<!-- network:begin -->` and `<!-- network:end -->` markers,
rewritten by `scripts/gen_network_block.py`. A drift test
(`lab/core/tests/test_disclosure.py`) fails when that copy differs. The
README and docs/INSTALL.md hold no copy, only a link to that page (M30-04).

The words are player copy (`.claude/rules/player-copy.md`): commands in
backticks, which read the same in a terminal and in Markdown, and no ticket,
ADR, module or doc name. Nothing here names a flavor, a product code or a
version (L6).
"""

from __future__ import annotations

__all__ = ["BEGIN", "END", "HEAD", "ROWS", "has_block", "lines", "render_doc", "render_markdown"]

BEGIN = "<!-- network:begin -->"
END = "<!-- network:end -->"

HEAD = (
    "What leaves your machine. Only `battlehoned sync` uploads, and only what you opted into: "
    "these seven are battlehoned's only network traffic, and no other command makes a request."
)

ROWS: tuple[str, ...] = (
    "`battlehoned doctor --check-builds` downloads the public list of game versions from "
    "wago.tools, a community-run public site of game data, and looks for your installed "
    "versions in it; nothing from your install is sent. Without `--check-builds`, "
    "`doctor` makes no network request.",
    "`battlehoned db2` and `battlehoned looks` download public game data from wago.tools: its list "
    "of game versions, and tables for one version at a time. A table request names that "
    "version: your installed one, or the one you give with `--build`. `battlehoned names "
    "fetch` downloads the tables that name races, classes, specs and professions the same "
    "way, for each version you have installed, and only the ones not already downloaded. "
    "`battlehoned char model` downloads the tables it needs for your installed version, once, and "
    "`battlehoned char upgrades` the item tables it scores with, its race table and the item icon "
    "tables, once. `battlehoned setup` downloads those tables when you say yes to its question. "
    "`battlehoned sync` and `battlehoned companion` also download those tables, the item icon "
    "tables among them, by themselves: after a game update for the new version, or when one of "
    "them is missing for your installed version, only if you have downloaded the item tables "
    "before, for any game version, only for a game whose characters' reports are sent, and not "
    "while sending is paused. `battlehoned sync` does it when you run it; the companion only "
    "while the game is not running. From v0.8.2, setup, sync and the companion also download, "
    "under those same rules, the talent tables (the ones `battlehoned talents` reads) and the "
    "name tables (the ones `battlehoned names fetch` downloads). Those requests go to "
    "wago.tools and "
    "hold what the others below do, the table's name and the version's build string; `--dry-run` "
    "and the site's read requests download nothing. "
    "`battlehoned talents` downloads the talent tables for the version it reads, your installed "
    "one or the one you give with `--build`, once; `battlehoned talents char` only with `--fetch`. "
    "`battlehoned lookup --fetch` downloads the item and zone tables (ItemSparse and AreaTable) "
    "for your installed version, only the ones not already downloaded; without `--fetch`, "
    "`battlehoned lookup` makes no network request. `battlehoned db2 fetch` downloads the one table "
    "you name, only when you run it: the one the crew commands name when it is missing "
    "downloads the game's map table, and the one `battlehoned log practice` "
    "names downloads the spell timing table; `battlehoned talents char --fetch` downloads the "
    "talent tables, the ones `battlehoned talents` reads; `battlehoned char sim-export` downloads "
    "nothing, and names the talent table it reads for `battlehoned db2 fetch`. Each of these requests sends the table's name and a "
    "build string, the number of the game version the table is for, and names the program "
    "asking: battlehoned, its version and its project page.",
    "`battlehoned blizzard fetch` asks Blizzard's own API for one character's public profile, "
    "gear, guild and portrait address, only when you run it. It asks only with the API client you "
    "created at develop.battle.net "
    "and gave to `battlehoned blizzard login`: the request names your region, the game and the "
    "character's names; the client ID and secret go only to Blizzard's sign-in address; "
    "nothing else from your install is sent. Without an API client nothing is asked.",
    "The picture addresses in battlehoned's reports, item icons on the gear and upgrades rows, "
    "profession icons and a character's portrait, point at two sites only, and battlehoned never "
    "opens them: whatever shows a report, such as the companion site's pages, loads them in "
    "your browser from Wowhead's icon site "
    "(wow.zamimg.com) and Blizzard's picture site (render.worldofwarcraft.com). An icon's "
    "request names the icon, the game's own name for it, so that site can tell which item "
    "or profession you are looking at; a portrait's request is the picture's path Blizzard's API gave for "
    "that character, so Blizzard can tell whose portrait you are looking at. A portrait is "
    "shown only for a player whose Blizzard profile you fetched. Like any page, each request "
    "carries your IP address and any cookies your browser keeps for that site. battlehoned itself "
    "sends nothing to either site.",
    "`battlehoned addons updates` asks GitHub's API (api.github.com) for the latest releases of "
    "the addons you name, or of every addon folder with a known GitHub repository with "
    "`--all`, only when you run it; never at start, on a timer or in the background. One "
    "request per repository, one at a time, at most 30 in a run, and a redirect is followed "
    "only to another GitHub address battlehoned lists. Each request names the repository (its "
    "owner and name, which may come from the addon's TOC file or from an addon app's "
    "record) and the program asking, battlehoned and its version, and carries your GitHub token "
    "when you kept one with `battlehoned addons key set github`; the token goes to "
    "api.github.com only, is kept in battlehoned's settings folder, readable by you only, and is "
    "never shown or logged. Like any request, each carries your IP address. Nothing else "
    "from your game folder is sent: no character, account or realm name, and no addon you "
    "did not ask about. `addons updates` downloads and installs nothing. "
    "`battlehoned addons install` and `battlehoned addons update` ask the same way for the release "
    "list (`addons install` for one repository, or not at all with `--file`; `addons "
    "update` for each addon you name, or every one with `--all`), then download the "
    "release's zip archive from GitHub (github.com, which sends it on from "
    "release-assets.githubusercontent.com; a redirect to any other address is refused), "
    "at most 200 MiB each, only when you run them, or when the companion applies a plan you "
    "queued on the site (below). The download carries "
    "no token and names the program asking, battlehoned and its version. The archive is kept in "
    "battlehoned's data folder, an archive kept already is not downloaded again when GitHub "
    "lists its SHA-256, and your game folder changes only after you confirm the plan.",
    "`battlehoned sync` uploads to the companion site you name with `battlehoned sync config` (its "
    "https address and its public key) or with the setup line you give `battlehoned sync setup`, "
    "which names the site and asks before anything goes to it, and only there: no redirect is "
    "followed. `battlehoned "
    "sync login` and `battlehoned sync setup` send the one-time invite code the site gave you, "
    "once, and keep the "
    "device token the site answers with in battlehoned's data folder, readable by you only and "
    "never shown or logged; the token goes only to that site. `battlehoned sync` sends, only "
    "when you run it and not while sending is paused with `battlehoned sync pause`, what is new "
    "for each character you opted in with `battlehoned sync scopes`, and only the scopes you "
    "chose: matches (your figures, the result, who killed you, and your record against "
    "each opponent and class), gear_talents (level, class, item ids, enchants, gems and "
    "the talent string), binds_macros (only how many key bindings and macros you have; the "
    "bindings and the text of the macros are not in it, they go with reports), crew (your crew book, with the ratings and notes you wrote: each player's "
    "name, realm, class, level and guild, your record against them, the matches, the "
    "prices asked in the Trade channel and what the Spy addon saw; never a chat line, a "
    "whisper, a GUID or a combat log line; kept private to you on the site, and sent only "
    "for a character you opted into `crew`, which no other scope includes) and reports (the `--json` report of each read command the site's pages show, "
    "kept private to you on the site, and including your key bindings and the full text of your macros; most are that character's, but some cover the whole "
    "game account or this computer: `doctor`, `snap list`, every `addons` report, `sv "
    "list`, and `char pvp`, which sends the account's match tallies and fights with your "
    "opponents' names; `log practice` holds your deaths in the newest combat log, each "
    "with the time and length of the fight, what you cast and tried with the game's "
    "reasons, the debuffs on you, and what killed you: a creature's name, or only that it "
    "was a player). The first send, and every `battlehoned sync --show`, lists what "
    "would go (each character's gear, talents, matches and reports, and for a crew book "
    "how many players and that it holds other players' names) and asks first, unless "
    "you add `--yes`; `battlehoned sync --dry-run --json` prints the whole packet word for "
    "word. While `battlehoned companion` "
    "runs and sending is not paused, it sends each new or finished match the same way, "
    "under the same scopes, without asking each time: a provisional one at most every 15 "
    "seconds while a combat log or the lab-addon's saved data changes, and the final one "
    "once nothing has changed for 45 seconds. Once the lab-addon's saved data has "
    "changed and the game is closed (20 seconds after the last change, and once when it "
    "starts), it sends the other scopes you chose the same way, gear and talents, binds "
    "and macros, and reports, never while the game runs; a crew book only after "
    "`battlehoned sync` has shown it to you. When you turned `battlehoned sync requests on`, it "
    "also answers the site's read requests every 30 seconds, even while the game runs: "
    "the one thing it does then, and a request only reads. When a report is made, account folder names "
    "are removed from it and every path in it is cut to its place in the game folder or a "
    "placeholder; a send whose report still holds an email address, a BattleTag, a GUID "
    "or your home folder's path is stopped. The "
    "crew book, ratings and notes included, is sent only under the `crew` scope. `battlehoned "
    "companion`, every 30 seconds while it runs, is not paused and the game is closed, and `battlehoned sync apply`, "
    "when you run it, send the device token to that site to fetch the plans you queued "
    "there with Apply on my PC, claim each one (so only one of your computers applies "
    "it, and give it back when it must wait), and tell it which were applied, with the id of the "
    "snapshot taken first, or refused; they send nothing read from your game folder, "
    "and nothing on your computer listens for the site. A plan to install or update an "
    "addon asks GitHub as above without asking you again: pressing the button on the site "
    "was your yes. Each request names the program asking, battlehoned and its "
    "version, and like any request carries your IP address.",
    "A link to another site, such as a dressing room or a character's profile, opens in "
    "your own browser, and only when you click it, carrying what that page needs: a "
    "character's name, realm, region and guild, and game ids such as race, body type, "
    "class, level and equipped item and bonus ids. battlehoned itself makes no request to it.",
)


def lines(indent: str = "") -> list[str]:
    """The block as terminal lines: the head after `indent`, then one `- `
    line per row, indented two spaces past it."""
    under = " " * len(indent)
    return [indent + HEAD, *(f"{under}  - {row}" for row in ROWS)]


def render_markdown() -> str:
    """The block as Markdown, markers included, ending in a newline."""
    body = [BEGIN, f"**{HEAD}**", "", *(f"- {row}" for row in ROWS), END]
    return "\n".join(body) + "\n"


def has_block(text: str) -> bool:
    """Whether `text` holds exactly one `BEGIN` line and one `END` line
    after it: a document meant to carry the block that has lost it is
    stale, not up to date."""
    return text.count(BEGIN) == 1 and text.count(END) == 1 and text.index(BEGIN) < text.index(END)


def render_doc(text: str) -> str:
    """`text` with every marked block replaced by `render_markdown()`.

    Each `BEGIN` line must be followed by an `END` line; the lines from one
    to the other, both included, are replaced. A document with an unpaired
    marker raises ValueError, so a broken copy is never silently left."""
    out: list[str] = []
    rest = text
    while True:
        start = rest.find(BEGIN)
        if start < 0:
            if END in rest:
                raise ValueError(f"{END} without {BEGIN}")
            out.append(rest)
            return "".join(out)
        stop = rest.find(END, start)
        if stop < 0:
            raise ValueError(f"{BEGIN} without {END}")
        if BEGIN in rest[start + len(BEGIN) : stop]:
            raise ValueError(f"{BEGIN} twice before {END}")
        if END in rest[:start]:
            raise ValueError(f"{END} without {BEGIN}")
        after = stop + len(END)
        if rest[after : after + 1] == "\n":
            after += 1
        out.append(rest[:start])
        out.append(render_markdown())
        rest = rest[after:]
