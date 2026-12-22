"""`battlehoned recap` (M26-06): the battlegrounds the combat logs show, newest
first, each provisional until its exit is in the log and final after it,
joined to the lab-addon's scoreboard (`recap`).

It reads only: the install (L1) and battlehoned's crew database, which it never
syncs or changes. Every name, realm and zone is other people's or the
game's text: printed only through `_say`, which escapes control characters;
`--json` is ASCII-escaped as everywhere.
"""

from collections.abc import Sequence
from typing import Annotated, NamedTuple

import pydantic
import typer

from battlehoned import combatlog, install, labaddon, layout, recap, region, worldpvp
from battlehoned.cli._cmd_live import _live_book
from battlehoned.cli._cmd_log import _logs_dir
from battlehoned.cli._common import (
    EXIT_USAGE,
    AccountOpt,
    CliError,
    FlavorOpt,
    JsonOpt,
    NotesOpt,
    RootOpt,
    _client_running,
    _emit,
    _handled,
    _map_table,
    _open_char,
    _Out,
    _plural,
    _say,
    _say_notes,
    _select_account,
    app,
)
from battlehoned.errors import BattlehonedError

_RECAP_MAX_LOGS = 1000  # the logs listed before the newest `recap.MAX_LOGS` are read

_RECAP_NOTES = [
    "The game writes the combat log a little at a time, when its buffer fills or every 5 "
    "minutes, so a match's last seconds and the line that leaves it can reach the file minutes "
    "after the scoreboard. Until that line is there the match is provisional; it is final "
    "once it is, once a newer log begins, or once the game is closed.",
    "The result and the teams come from the lab-addon's crew book, which the game saves only "
    "at /reload or logout: a match with no saved scoreboard has no result yet.",
    "Damage counts your hits and your pet's and guardians', overkill included; the "
    "scoreboard counts pets (seen on 2026-12-13); whether it counts overkill is not yet "
    "confirmed. Killing blows count the players you or your pet finished off, not pets "
    "or guardians. Against each player, the counts are only the deaths between the two of you.",
    "A match shorter than a minute is left out: a battleground joined and left at once.",
    "A summary to sync is made only for a match of your last session: battlehoned knows your "
    "character's level at its last save, not before.",
    "Not yet confirmed: whether healing counts as the scoreboard counts it (your heals less "
    "overhealing), and whether a hunter's Feign Death is logged as a death.",
]


class RecapReport(_Out):
    """`battlehoned recap --json`: the battlegrounds and arenas the newest combat
    logs show, newest first (`matches`, each a `recap.RecapMatch`, with its
    `summary`, the sync packet's `MatchSummary`, when it can be built), or
    with `--last` or `--match N` that one match alone (`shown`, its number).
    `characters` counts your characters the log can name; `logs` the combat
    logs found; `unread` the logs left out for size. `region`: the game's
    region the summaries carry, null when none is known. `words` says why
    there is nothing to list; `lines` are the text output's lines."""

    flavor_folder: str
    account: str
    characters: int
    logs: int
    shown: int | None
    total: int
    matches: list[recap.RecapMatch]
    region: str | None
    words: str | None
    unread: list[str] = pydantic.Field(default_factory=list)
    lines: list[str]
    notes: list[str]


def _recap_characters(lay: layout.Layout, account: str) -> dict[str, recap.Character]:
    """What each of your characters' lab-addon records gives, by game id."""
    second = layout.has_second_names(lay)
    out: dict[str, recap.Character] = {}
    for c in labaddon.read_all(lay, account=account):
        record = c.record
        if not isinstance(record, labaddon.CharDBV5):
            continue
        ident = record.identity
        if not isinstance(ident, labaddon.IdentityV5) or not isinstance(ident.guid, str):
            continue
        name = ident.name if isinstance(ident.name, str) and ident.name else None
        if name is not None and second and isinstance(ident.second_name, str):
            name = f"{name}-{ident.second_name}"
        realm = ident.realm if isinstance(ident.realm, str) and ident.realm else None
        if ident.realm_from == "full_name":
            realm = None  # very likely the second name on Forever, never a realm
        level: int | None = None
        talents = record.talents
        legacy = talents.legacy if talents is not None else None
        if isinstance(legacy, labaddon.LegacyTalents) and isinstance(legacy.player_level, int):
            level = legacy.player_level
        saved = c.mtime_ns // 1_000_000_000 if c.mtime_ns is not None else None
        out[ident.guid] = recap.Character(name=name, realm=realm, level=level, saved_at=saved)
    return out


def _recap_clock(seconds: int) -> str:
    minutes, rest = divmod(max(seconds, 0), 60)
    return f"{minutes}m{rest:02d}s"


def _recap_when(seconds: int) -> str:
    import time

    return time.strftime("%Y-%m-%d %H:%M", time.localtime(seconds))


_RECAP_RESULT = {
    "win": "your side won",
    "loss": "your side lost",
    "draw": "a draw",
    "unknown": "no result saved",
}


def _recap_line(m: recap.RecapMatch) -> str:
    p = m.player
    return (
        f"  {m.number}. {_recap_when(m.started_at)} {m.map_name}, {_recap_clock(m.duration_seconds)}, "
        f"{_RECAP_RESULT[m.result]}, {m.status}: {_plural(p.killing_blows, 'killing blow')}, "
        f"{_plural(p.deaths, 'death')}, {p.damage:,} damage, {p.healing:,} healing"
    )


def _recap_detail(m: recap.RecapMatch) -> list[str]:
    p = m.player
    if m.status == "final":
        how = {
            "left": "left the battleground",
            "new_log": "a newer combat log began",
            "client_closed": "the game is closed",
        }[m.ended_by or "left"]
        status = f"final ({how})"
    else:
        status = "provisional: the line leaving it is not in the log yet"
    lines = [
        f"Match {m.number}: {m.map_name} ({m.kind}), {_recap_when(m.started_at)}, "
        f"{_recap_clock(m.duration_seconds)}",
        f"  Status: {status}",
        f"  Result: {_RECAP_RESULT[m.result]}"
        + ("" if m.scoreboard else " (no scoreboard in the crew book for it)"),
        f"  You: {p.damage:,} damage, {p.healing:,} healing, "
        f"{_plural(p.killing_blows, 'killing blow')}, {_plural(p.deaths, 'death')}",
    ]
    if m.logged == 0:
        lines.append("  The combat log was off during it: nothing it did was logged.")
    if m.uncredited:
        no_one = "death" if m.uncredited == 1 else "deaths"
        lines.append(f"  {m.uncredited} {no_one} no player was credited with")
    for k in m.killers:
        spell = f" with {k.spell}" if k.spell else " in melee" if k.spell_id is None else ""
        lines.append(f"  Killed by {k.name}{spell} at {_recap_clock(int(k.at_seconds))}")
    if m.opponents:
        lines.append("  Against you:")
        for o in m.opponents:
            cls = f" ({o.class_name})" if o.class_name else ""
            lines.append(f"    {o.name}{cls}: you killed them {o.wins}, they killed you {o.losses}")
    if m.classes:
        lines.append(
            "  By class: "
            + "; ".join(
                f"{c.class_name}: {_plural(c.opponents, 'player')}, you killed them {c.wins}, "
                f"they killed you {c.losses}"
                for c in m.classes
            )
        )
    if m.summary is None and m.summary_words:
        lines.append(f"  No summary to sync: {m.summary_words}.")
    return lines


def _recap_pick(last: bool, number: int | None) -> int | None:
    if last and number is not None:
        raise CliError("give --last or --match, not both", EXIT_USAGE)
    if number is not None and number < 1:
        raise CliError("--match counts from 1, the newest match", EXIT_USAGE)
    return 1 if last else number


class _RecapFound(NamedTuple):
    """What `_recap_found` read: the matches, newest first; why there are
    none (None when there are some); the logs left unread; and what the
    report names besides: how many characters are yours, how many logs
    were read, and the region."""

    found: list[recap.RecapMatch]
    words: str | None
    unread: list[str]
    characters: int
    logs: int
    region: str | None


def _recap_found(
    inst: install.Install, chosen: install.Flavor, lay: layout.Layout, account: str
) -> _RecapFound:
    """Every match the flavor's combat logs show for the account: what
    `battlehoned recap` lists and `battlehoned sync` sends (M26-07)."""
    # Imported here, as `live recap` does: only `crew` loads the crew
    # database's module until it is needed.
    from battlehoned import crewdb
    from battlehoned.cli._cmd_crew import _owner_guids

    owners, _without = _owner_guids(lay, account)
    folder = _logs_dir(lay)
    logs = combatlog.find_logs(folder)[-_RECAP_MAX_LOGS:] if folder is not None else []
    book = _live_book(lay, account)
    second = layout.has_second_names(lay)
    try:
        pvp_maps = crewdb.world_maps(chosen.folder, account)
    except crewdb.CrewDbError:
        pvp_maps = set()
    pvp_maps |= {m.map_id for m in book.matches if m.map_id is not None}
    maps = _map_table(chosen.version).usable()

    def is_pvp(state: worldpvp.ZoneState) -> bool:
        return worldpvp.in_match(state, pvp_maps, maps=maps)

    try:
        reading = region.read(lay.flavor_path)
        where: str | None = reading.region
    except (BattlehonedError, OSError):
        where = None
    book_region = book.book.region if book.book is not None else None
    players = {p.key: p for p in book.book.players} if book.book is not None else {}

    unread: list[str] = []
    found: list[recap.RecapMatch] = []
    words: str | None = None
    if not owners:
        words = (
            "battlehoned does not know which characters are yours yet: log in once with the "
            "lab-addon on, then /reload."
        )
    elif not logs:
        words = "No combat log: type /combatlog in game to start one."
    else:
        found = recap.matches(
            logs,
            owners,
            is_pvp=is_pvp,
            book=book.matches,
            players=players,
            characters=_recap_characters(lay, account),
            region=where,
            book_region=book_region,
            second_names=second,
            client_running=_client_running(inst, chosen),
            notes=unread,
        )
        if not found:
            words = "The combat logs show no battleground or arena."
    shown_region = where or (region.region_of(book_region) if book_region else None)
    return _RecapFound(found, words, unread, len(owners), len(logs), shown_region)


@app.command("recap", short_help="Your battlegrounds from the combat log, newest first.")
@_handled
def recap_command(
    last: Annotated[
        bool, typer.Option("--last", help="Show the newest match alone, in full.")
    ] = False,
    number: Annotated[
        int | None,
        typer.Option(
            "--match",
            metavar="N",
            help="Show match N of the list alone, in full (1 is the newest).",
            show_default=False,
        ),
    ] = None,
    account: AccountOpt = None,
    root: RootOpt = None,
    flavor: FlavorOpt = None,
    json_out: JsonOpt = False,
    notes_out: NotesOpt = False,
) -> None:
    """The battlegrounds and arenas the combat logs show, newest first: the
    map, how long, the result from the crew book's scoreboard, your damage,
    healing, killing blows and deaths, and whether the recap is provisional
    (the line leaving the match is not in the log yet) or final. With --last
    or --match N, one match in full: who killed you, with what and when,
    your record against each opponent and each class. Reads only.

    \f
    JSON: RecapReport."""
    shown = _recap_pick(last, number)
    inst, chosen, lay = _open_char(root, flavor, account)
    acct = _select_account(lay, account)
    got = _recap_found(inst, chosen, lay, acct.folder)
    found, words, unread = got.found, got.words, got.unread
    total = len(found)
    listed: Sequence[recap.RecapMatch] = found
    if shown is not None and total:
        if shown > total:
            many = "1 match" if total == 1 else f"{total} matches"
            raise CliError(f"no match {shown}: the combat logs show {many}")
        listed = [found[shown - 1]]
    lines: list[str] = []
    if words is not None:
        lines.append(words)
    elif shown is not None:
        lines += _recap_detail(listed[0])  # `words` is set when nothing was found
    else:
        lines.append(f"Battlegrounds and arenas in the combat logs, newest first: {total}.")
        lines += [_recap_line(m) for m in listed]
    lines += [u[0].upper() + u[1:] + "." for u in unread]
    report = RecapReport(
        flavor_folder=chosen.folder,
        account=acct.folder,
        characters=got.characters,
        logs=got.logs,
        shown=shown,
        total=total,
        matches=list(listed),
        region=got.region,
        words=words,
        unread=unread,
        lines=lines,
        notes=_RECAP_NOTES,
    )
    if json_out:
        _emit(report)
        return
    for line in lines:
        _say(line)
    _say_notes(_RECAP_NOTES, notes_out)
