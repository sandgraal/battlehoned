"""The crew book as the site takes it: the `crew` sync scope (M27-27).

ADR-0036 and its amendment by ADR-0050 (2026-12-14): with the player's own
opt-in `crew` scope, separate from `reports`, the crew book, ratings and
notes included, may go to the site, private to the player. This module holds
what goes and builds it. It reads battlehoned's crew database only through
`crewdb`'s read-only readers (`read`, `matches`, `fights`, `trade_lines`),
never the game folder and never a writer: it syncs nothing into the database
first, so what is sent is what the player's last `battlehoned crew` command left
there (`battlehoned crew sync` brings it up to date).

Five kinds, each a compact body of its own (never a command's whole `--json`
report, which holds chat text, links and the notes of every row):

- `crew list`: every player the database keeps, in pages of whole players
  that each fit a report's cap (`MAX_REPORT_BYTES`), newest-seen first;
- `crew show`: one player's row and the fights their record is added up from,
  for the players with a rating, a note or a fight (the `MAX_SHOW` most
  recently seen);
- `crew matches`: the matches the database keeps, with the keys on each side;
- `crew prices`: the prices asked in the Trade channel, one row per item, with
  who asked and when, and never a line's text;
- `spy list`: the players the Spy addon saw, with what Spy kept of each.

Never in any body: a GUID, a whisper, a group invite, a chat line, a log
line, a profile link, a path or the game account's folder name. A body
carries only the player's own rating and note, other players' names and
realms as the game shows them (ADR-0036), and counts. Every list is bounded;
where a list would pass its cap, the oldest rows are left out and the body
says how many (`cut`).
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from typing import Annotated, Any, Final, Literal, get_args

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError

from battlehoned import crewdb, nemesis

__all__ = [
    "CREW_BODIES",
    "CREW_KINDS",
    "MAX_FIGHTS",
    "MAX_LIST_PAGES",
    "MAX_MATCHES",
    "MAX_PRICES",
    "MAX_SHOW",
    "CrewFight",
    "CrewKind",
    "CrewListBody",
    "CrewMatch",
    "CrewMatchesBody",
    "CrewPlayer",
    "CrewPriceRow",
    "CrewPricesBody",
    "CrewRef",
    "CrewShowBody",
    "CrewSpyRow",
    "SpyListBody",
    "build",
    "crew_model",
    "fit",
]

CrewKind = Literal["crew list", "crew show", "crew matches", "crew prices", "spy list"]
CREW_KINDS: Final[tuple[str, ...]] = get_args(CrewKind)
"""The crew-scope kinds, as the command is typed after `battlehoned` (`spy list`
is Spy's list, kept in the crew database). A closed list."""

MAX_BYTES: Final = 512 * 1024 - 1024
"""A body is cut to this, under `syncpacket.MAX_REPORT_BYTES`."""
MAX_LIST_PAGES: Final = 40
"""At most this many `crew list` pages (about 12,000 players)."""
MAX_SHOW: Final = 300
"""At most this many `crew show` items per book."""
MAX_FIGHTS: Final = 200
"""At most this many fights in one `crew show` body (the newest)."""
MAX_MATCHES: Final = 500
MAX_PRICES: Final = 2000
MAX_SPY: Final = 3000
MAX_NOTE: Final = 2000

# crewdb keeps a key and a class, role, guild or instance text up to 256
# BYTES (`crewdb.KEY_MAX_BYTES`, `TEXT_MAX_BYTES`), so at most 256 characters;
# the cap here is in characters and so never refuses a row crewdb accepts.
Key = Annotated[str, StringConstraints(min_length=1, max_length=256)]
Text = Annotated[str, StringConstraints(max_length=256)]
Seconds = Annotated[int, Field(ge=0, le=10**11)]
Count = Annotated[int, Field(ge=0, le=10**9)]


class _Model(BaseModel):
    model_config = ConfigDict(
        frozen=True,
        extra="forbid",
        json_schema_serialization_defaults_required=True,
        hide_input_in_errors=True,
    )


class CrewSpyRow(_Model):
    """What the Spy addon kept of one player (`crewdb.CrewSpy`), without the
    character it was seen by."""

    last_seen: Seconds | None
    zone: Text | None
    sub_zone: Text | None
    level: Annotated[int, Field(ge=0, le=1000)] | None
    class_token: Text | None
    guild: Text | None
    is_enemy: bool | None
    sightings: Count
    kos: bool
    wins: Count
    losses: Count


class CrewPlayer(_Model):
    """One player the crew database keeps: the key as stored, their names,
    what the game gave of them, the player's own rating and note, and the
    record against them. The rating and the note are the player's own words
    (`note` at most 2,000 characters)."""

    key: Key
    game_name: Text
    first_name: Text
    second_name: Text | None
    realm: Text | None
    class_token: Text | None
    level: Annotated[int, Field(ge=0, le=1000)] | None
    role: Text | None
    guild: Text | None
    met: Count | None
    first: Seconds | None
    last: Seconds | None
    rating: Literal["good", "bad"] | None
    note: Annotated[str, StringConstraints(max_length=MAX_NOTE)] | None
    in_game_list: bool
    allied: Count
    faced: Count
    allied_won: Count
    faced_won: Count
    pvp_last: Seconds | None
    world_faced: Count
    world_allied: Count
    world_kills: Count
    world_deaths: Count
    record: nemesis.Record | None
    spy: CrewSpyRow | None


MAX_KEEP: Final = MAX_LIST_PAGES + MAX_SHOW + 3
"""Every item one book can make: all list pages, all shows, matches, prices, spy."""


class CrewRef(_Model):
    """One item of the book as it stands: its kind and subject."""

    kind: CrewKind
    subject: Text


class CrewListBody(_Model):
    """`crew list`, page `page` of `pages`: `players` newest-seen first of the
    `total` the database keeps; `cut` counts the players past the last page
    that fit, left out. Page 1 also holds `keep`, every item the book makes
    now: the site deletes the character's crew rows that are not in it, so a
    forgotten player, or a shorter book, leaves nothing behind (ADR-0036
    term 5). Other pages hold none."""

    page: Annotated[int, Field(ge=1, le=MAX_LIST_PAGES)]
    pages: Annotated[int, Field(ge=1, le=MAX_LIST_PAGES)]
    total: Count
    cut: Count
    players: list[CrewPlayer] = Field(max_length=20_000)
    keep: list[CrewRef] = Field(max_length=MAX_KEEP)


class CrewFight(_Model):
    """One fight a record is added up from (`nemesis.Fight`), without its
    combat-log line ids."""

    source: nemesis.Source
    at: Seconds
    place: Text | None
    kills: Count
    deaths: Count
    team: nemesis.Result | None


class CrewShowBody(_Model):
    """`crew show`: one player and their fights, newest first; `fights_cut`
    counts the older ones left out."""

    player: CrewPlayer
    fights: list[CrewFight] = Field(max_length=MAX_FIGHTS)
    fights_cut: Count


class CrewMatch(_Model):
    """One match the database keeps: when, where, the kind, whether your side
    won, and the keys on each side."""

    at: Seconds
    map: Text | None
    kind: Literal["bg", "arena", "shuffle"]
    won: bool | None
    team: list[Key] = Field(max_length=80)
    foes: list[Key] = Field(max_length=80)


class CrewMatchesBody(_Model):
    """`crew matches`, newest first; `cut` counts the older ones left out."""

    total: Count
    cut: Count
    matches: list[CrewMatch] = Field(max_length=MAX_MATCHES)


class CrewPriceRow(_Model):
    """A price a Trade line asked (or, when it buys, offered) for one item:
    never the line's text."""

    item_id: Annotated[int, Field(ge=0, le=2**31 - 1)]
    item_name: Text
    copper: Annotated[int, Field(ge=0, le=10**12)] | None
    written: Annotated[str, StringConstraints(max_length=64)] | None
    side: Literal["sell", "buy"] | None
    who: Key
    last_at: Seconds
    times: Count


class CrewPricesBody(_Model):
    """`crew prices`, newest line first; `cut` counts the older rows left out."""

    lines_kept: Count
    cut: Count
    rows: list[CrewPriceRow] = Field(max_length=MAX_PRICES)


class SpyListBody(_Model):
    """`spy list`: the players Spy saw, latest sighting first; `cut` counts
    the older ones left out."""

    total: Count
    cut: Count
    players: list[CrewPlayer] = Field(max_length=MAX_SPY)


CREW_BODIES: Final[Mapping[str, type[BaseModel]]] = {
    "crew list": CrewListBody,
    "crew show": CrewShowBody,
    "crew matches": CrewMatchesBody,
    "crew prices": CrewPricesBody,
    "spy list": SpyListBody,
}


def crew_model(kind: str) -> type[BaseModel]:
    """The model `kind`'s body validates against; `KeyError` for a kind that is
    not a crew kind."""
    return CREW_BODIES[kind]


# ─── building ────────────────────────────────────────────────────────────────


def fit[T: BaseModel](
    rows: Sequence[T], make: Callable[[Sequence[T]], dict[str, Any]], reserve: int = 0
) -> int:
    """How many of `rows` (newest first) fit a body: the largest prefix whose
    `make(prefix)` is at most `MAX_BYTES`, found by halving, and at least one
    row when one alone fits."""
    from battlehoned import syncpacket

    def fits(n: int) -> bool:
        return syncpacket.body_bytes(make(rows[:n])) <= MAX_BYTES - reserve

    if fits(len(rows)):
        return len(rows)
    lo, hi = 0, len(rows)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if fits(mid):
            lo = mid
        else:
            hi = mid - 1
    return lo


def _spy_row(seen: crewdb.CrewSpy | None) -> CrewSpyRow | None:
    if seen is None:
        return None
    return CrewSpyRow(
        last_seen=seen.last_seen,
        zone=seen.zone,
        sub_zone=seen.sub_zone,
        level=seen.level,
        class_token=seen.class_token,
        guild=seen.guild,
        is_enemy=seen.is_enemy,
        sightings=seen.sightings,
        kos=seen.kos,
        wins=seen.wins,
        losses=seen.losses,
    )


def player_of(row: crewdb.CrewRow) -> CrewPlayer:
    """`row` as the site takes it: no GUID, link, chat, score or log id."""
    return CrewPlayer(
        key=row.key,
        game_name=row.game_name or row.key,
        first_name=row.first_name or row.key,
        second_name=row.second_name,
        realm=row.realm,
        class_token=row.class_token,
        level=row.level,
        role=row.role,
        guild=row.guild,
        met=row.met,
        first=row.first,
        last=row.last,
        rating=row.rating,
        note=row.note,
        in_game_list=row.in_game_list,
        allied=row.allied,
        faced=row.faced,
        allied_won=row.allied_won,
        faced_won=row.faced_won,
        pvp_last=row.pvp_last,
        world_faced=row.world_faced,
        world_allied=row.world_allied,
        world_kills=row.world_kills,
        world_deaths=row.world_deaths,
        record=row.record,
        spy=_spy_row(row.spy),
    )


def _last_seen(row: crewdb.CrewRow) -> int:
    """The latest time anything saw them: a group, a match, an open-world
    fight or a Spy sighting."""
    seen = [
        t
        for t in (
            row.last,
            row.pvp_last,
            row.world_last,
            row.spy.last_seen if row.spy is not None else None,
        )
        if t is not None
    ]
    return max(seen, default=0)


def _newest_first(rows: Sequence[crewdb.CrewRow]) -> list[crewdb.CrewRow]:
    return sorted(rows, key=lambda r: (-_last_seen(r), r.key))


def _safe_players(
    rows: Sequence[crewdb.CrewRow], skipped: list[str]
) -> list[tuple[crewdb.CrewRow, CrewPlayer]]:
    """Each row as `CrewPlayer`; a row the models refuse is left out and
    counted in `skipped`, never raised."""
    out: list[tuple[crewdb.CrewRow, CrewPlayer]] = []
    for row in rows:
        try:
            out.append((row, player_of(row)))
        except ValidationError:
            skipped.append("a player the site's shape does not take")
    return out


def _pages(
    players: Sequence[CrewPlayer], others: Sequence[CrewRef], reserve: int
) -> list[dict[str, Any]]:
    """`players` (newest-seen first) in `crew list` bodies, each as many whole
    players as fit with `reserve` bytes left for page 1's `keep`, at most
    `MAX_LIST_PAGES` of them; page 1's `keep` is every page and `others`."""
    total = len(players)
    spans: list[list[CrewPlayer]] = []
    rest = list(players)
    while rest and len(spans) < MAX_LIST_PAGES:

        def make(prefix: Sequence[CrewPlayer]) -> dict[str, Any]:
            return CrewListBody(
                page=1, pages=MAX_LIST_PAGES, total=total, cut=0, players=list(prefix), keep=[]
            ).model_dump(mode="json")

        n = fit(rest, make, reserve=reserve)
        if n == 0:
            break  # one player alone does not fit: cannot happen within the bounds
        spans.append(rest[:n])
        rest = rest[n:]
    if not spans:
        spans = [[]]
    keep = [CrewRef(kind="crew list", subject=str(n)) for n in range(1, len(spans) + 1)]
    keep += others
    return [
        CrewListBody(
            page=n,
            pages=len(spans),
            total=total,
            cut=len(rest),
            players=span,
            keep=keep if n == 1 else [],
        ).model_dump(mode="json")
        for n, span in enumerate(spans, 1)
    ]


def _show_bodies(
    rows: Sequence[tuple[crewdb.CrewRow, CrewPlayer]],
    fights_of: Callable[[str], list[nemesis.Fight]],
    skipped: list[str],
) -> list[tuple[str, dict[str, Any]]]:
    """A `crew show` body, with the key as its subject, for each player with a
    rating, a note or a fight, the newest-seen `MAX_SHOW` of them."""
    chosen = [(r, p) for r, p in rows if r.rating or r.note or r.record is not None]
    out: list[tuple[str, dict[str, Any]]] = []
    for row, player in chosen[:MAX_SHOW]:
        fights = sorted(fights_of(row.key), key=lambda f: -f.at)
        try:
            shown = [
                CrewFight(
                    source=f.source,
                    at=max(f.at, 0),
                    place=f.place,
                    kills=f.kills,
                    deaths=f.deaths,
                    team=f.team,
                )
                for f in fights[:MAX_FIGHTS]
            ]
            body = CrewShowBody(
                player=player, fights=shown, fights_cut=max(len(fights) - len(shown), 0)
            )
        except ValidationError:
            skipped.append("a player's fights the site's shape does not take")
            continue
        out.append((row.key, body.model_dump(mode="json")))
    return out


def _matches_body(rows: Sequence[crewdb.CrewMatchRow]) -> dict[str, Any]:
    newest = sorted(rows, key=lambda m: -m.at)[:MAX_MATCHES]
    made = [
        CrewMatch(
            at=max(m.at, 0),
            map=m.map,
            kind=m.kind,
            won=m.won,
            team=m.team[:80],
            foes=m.foes[:80],
        )
        for m in newest
    ]

    def make(prefix: Sequence[CrewMatch]) -> dict[str, Any]:
        return CrewMatchesBody(total=len(rows), cut=0, matches=list(prefix)).model_dump(mode="json")

    n = fit(made, make)
    return CrewMatchesBody(total=len(rows), cut=len(rows) - n, matches=made[:n]).model_dump(
        mode="json"
    )


def _prices_body(trade: crewdb.TradeLines) -> dict[str, Any]:
    rows = [
        CrewPriceRow(
            item_id=a.item_id,
            item_name=a.item_name,
            copper=a.copper,
            written=a.written,
            side=line.side,
            who=line.who,
            last_at=max(line.last_at, 0),
            times=line.times,
        )
        for line in trade.lines
        for a in line.asked
    ][:MAX_PRICES]

    def make(prefix: Sequence[CrewPriceRow]) -> dict[str, Any]:
        return CrewPricesBody(lines_kept=trade.kept, cut=0, rows=list(prefix)).model_dump(
            mode="json"
        )

    n = fit(rows, make)
    return CrewPricesBody(lines_kept=trade.kept, cut=len(rows) - n, rows=rows[:n]).model_dump(
        mode="json"
    )


def _spy_body(rows: Sequence[crewdb.CrewRow]) -> dict[str, Any]:
    seen = sorted(
        (r for r in rows if r.spy is not None),
        key=lambda r: (-(r.spy.last_seen or 0 if r.spy else 0), r.key),
    )[:MAX_SPY]
    players = [player_of(r) for r in seen]

    def make(prefix: Sequence[CrewPlayer]) -> dict[str, Any]:
        return SpyListBody(total=len(seen), cut=0, players=list(prefix)).model_dump(mode="json")

    n = fit(players, make)
    return SpyListBody(total=len(seen), cut=len(seen) - n, players=players[:n]).model_dump(
        mode="json"
    )


def _try(
    make: Callable[[], dict[str, Any] | None], what: str, skipped: list[str]
) -> dict[str, Any] | None:
    try:
        return make()
    except ValidationError:
        skipped.append(f"{what} the site's shape does not take")
        return None


def build(
    flavor_folder: str,
    account: str,
    *,
    second_names: bool = False,
    skipped: list[str] | None = None,
    emptied: bool = False,
) -> list[tuple[str, str, dict[str, Any]]]:
    """Every crew body of one game account's crew database, as `(kind,
    subject, body)`: `crew list` pages first (subject `1`, `2`, ...; page 1
    names every item of the book in `keep`), then `crew show` (the player's
    key), then one each of `crew matches`, `crew prices` and `spy list`
    (subject empty) that has something to say. Reads through `crewdb`'s
    read-only readers. A book with no player gives nothing, unless `emptied`
    says this computer sent that book before (`crew forget --all` removes the
    database): then one empty page 1, so what the site holds is cleared. A
    computer that never had a book sends nothing, so it cannot empty another's.
    A row the models refuse is left out and named in `skipped`
    (never raised)."""
    skipped = skipped if skipped is not None else []
    rows = crewdb.read(flavor_folder, account, None, second_names=second_names)
    if not rows:
        return [("crew list", "1", p) for p in _pages([], [], 0)] if emptied else []
    made = _safe_players(_newest_first(rows), skipped)
    by_key: dict[str, list[nemesis.Fight]] = {}
    for fight in crewdb.fights(flavor_folder, account):
        by_key.setdefault(fight.key, []).append(fight)
    shows = _show_bodies(made, lambda k: by_key.get(k, []), skipped)
    rest: list[tuple[str, str, dict[str, Any]]] = []
    matches = crewdb.matches(flavor_folder, account)
    if matches:
        body = _try(lambda: _matches_body(matches), "the matches", skipped)
        if body is not None:
            rest.append(("crew matches", "", body))
    trade = crewdb.trade_lines(flavor_folder, account, MAX_PRICES)
    if trade.lines:
        priced = _try(lambda: _prices_body(trade), "the prices", skipped)
        if priced is not None and priced["rows"]:
            rest.append(("crew prices", "", priced))
    if any(r.spy is not None for r, _ in made):
        spied = _try(lambda: _spy_body([r for r, _ in made]), "the Spy list", skipped)
        if spied is not None:
            rest.append(("spy list", "", spied))
    others = [CrewRef(kind="crew show", subject=key) for key, _ in shows]
    others += [CrewRef(kind=k, subject=sub) for k, sub, _ in rest]  # type: ignore[arg-type]
    # Room for page 1's `keep`, at its largest (every page).
    worst = [CrewRef(kind="crew list", subject=str(n)) for n in range(1, MAX_LIST_PAGES + 1)]
    from battlehoned import syncpacket

    reserve = syncpacket.body_bytes(
        {"keep": [r.model_dump(mode="json") for r in (*worst, *others)]}
    )
    pages = _pages([p for _, p in made], others, reserve)
    out: list[tuple[str, str, dict[str, Any]]] = [
        ("crew list", str(page["page"]), page) for page in pages
    ]
    out += [("crew show", key, body) for key, body in shows]
    out += rest
    return out
