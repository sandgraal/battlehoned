"""`battlehoned addons errors` and `battlehoned addons usage` (M25-23, ADR-0047): the Lua
errors and the per-addon memory and CPU the lab-addon recorded."""

from datetime import UTC, datetime

from battlehoned import addonruntime, labaddon
from battlehoned.cli._common import (
    FlavorOpt,
    JsonOpt,
    NotesOpt,
    RootOpt,
    _emit,
    _handled,
    _open,
    _Out,
    _plural,
    _say,
    _say_notes,
    addons_app,
)

# ─── addons errors ───────────────────────────────────────────────────────────


class AddonsErrorsReport(_Out):
    """`battlehoned addons errors --json`."""

    flavor_folder: str
    errors: addonruntime.ErrorsSummary
    notes: list[str]


ERRORS_WHAT = (
    "Battlehoned, the Lab's own addon, keeps the Lua errors the game's error handler sees, in each "
    "character's saved data, which the game writes when you log out or type /reload. Each "
    "error is kept once with how many times it was seen, at most 200 of them; the one seen "
    "longest ago is dropped first. The handler Battlehoned sets passes every error on to the one "
    "it replaced, so BugSack or the game's own error window still sees it."
)
ERRORS_SWITCH = (
    "In the game, /battlehoned errors off stops keeping them, /battlehoned errors on starts again and "
    "/battlehoned errors clear forgets them; /battlehoned errors says what it holds."
)
ERRORS_WHERE = (
    "The addon is the folder under Interface/AddOns the error's message, or else its stack, "
    "names, with the file and line there. An error in the game's own code names no addon."
)
ERRORS_NOTES = [ERRORS_WHAT, ERRORS_SWITCH, ERRORS_WHERE]

NO_FOLDER = "No addon folder named in the message or stack"
REFUSED = (
    "another addon (BugGrabber, if installed) keeps the error handler; Battlehoned records no "
    "errors this session; that addon still shows them"
)

_HANDLER_WORDS = {
    "chained": "set",
    "refused": REFUSED,
    "replaced": "replaced later by another addon's",
    "missing": "not available in this game",
    "not set": "not set (paused)",
}


def _seen_at(seconds: int | None) -> str:
    if seconds is None:
        return "an unknown time"
    return datetime.fromtimestamp(seconds, UTC).strftime("%Y-%m-%d %H:%M UTC")


def _first_line(text: str) -> str:
    line = text.splitlines()[0] if text else ""
    return line if len(line) <= 200 else line[:199] + "…"


@addons_app.command("errors", short_help="Lua errors addons raised, as Battlehoned kept them.")
@_handled
def addons_errors(
    root: RootOpt = None,
    flavor: FlavorOpt = None,
    json_out: JsonOpt = False,
    notes_out: NotesOpt = False,
) -> None:
    """The Lua errors Battlehoned, the Lab's own addon, kept on every character of
    this game version, grouped by the addon that raised them, the most seen
    first, with the file and line. Reads only.

    \f
    JSON: AddonsErrorsReport."""
    _, chosen, lay = _open(root, flavor)
    summary = addonruntime.errors_of(labaddon.survey(lay).characters)
    if json_out:
        _emit(
            AddonsErrorsReport(
                flavor_folder=chosen.folder, errors=summary, notes=list(ERRORS_NOTES)
            )
        )
        return
    caveat = _errors_caveat(summary)
    if not summary.groups:
        _say("No addon errors kept.")
    else:
        total = sum(g.count for g in summary.groups)
        _say(f"{_plural(total, 'error')} kept, from {_plural(len(summary.groups), 'source')}:")
        for group in summary.groups:
            name = group.addon or NO_FOLDER
            if group.interface:
                name += " (the game's own interface)"
            _say(f"  {name}: {_plural(group.count, 'time')}")
            for error in group.errors:
                where = f"{error.file}:{error.line}" if error.file else "no file named"
                _say(
                    f"    {error.count}x  {where}  {_first_line(error.message)}  "
                    f"(last {_seen_at(error.last_seen)})"
                )
    for record in summary.records:
        if record.state == "kept" and record.handler and record.handler != "chained":
            words = _HANDLER_WORDS[record.handler]
            if record.handler == "refused":
                _say(f"  {record.character}: {words}.")
            else:
                _say(f"  {record.character}: the error handler was {words}.")
    _say_notes(ERRORS_NOTES, notes_out, caveat)


def _errors_caveat(summary: addonruntime.ErrorsSummary) -> str | None:
    if summary.files_read == 0:
        return (
            "No character's Battlehoned saved data was read. Install the Lab's addon with battlehoned "
            "addon install lab, play, and log out or type /reload."
        )
    if not any(r.state == "kept" for r in summary.records):
        return (
            "No character's saved data holds addon errors yet: the Battlehoned addon there is "
            "older, or the errors are switched off. battlehoned addon install lab updates it."
        )
    dropped = sum(r.dropped + r.missed for r in summary.records)
    if dropped:
        return f"{_plural(dropped, 'error')} seen in the game could not be kept (the limit)."
    return None


# ─── addons usage ────────────────────────────────────────────────────────────


class AddonsUsageReport(_Out):
    """`battlehoned addons usage --json`."""

    flavor_folder: str
    usage: addonruntime.UsageSummary
    notes: list[str]


USAGE_WHAT = (
    "Battlehoned, the Lab's own addon, samples each loaded addon's memory once a minute out of "
    "combat while you have it on (/battlehoned resources on in the game; off by default), and "
    "keeps the last 60 samples of the session in the character's saved data. Addons are "
    "ranked by memory at the last sample."
)
USAGE_CPU = (
    "CPU time is sampled only when the game's scriptProfile setting is on, which Battlehoned never "
    "turns on: type /console scriptProfile 1 and then /reload. Battlehoned reads the setting once a "
    "session, at its first sample. scriptProfile costs frame rate while on; turn it off with "
    "/console scriptProfile 0 and a /reload. Each memory sample may cause a brief stutter "
    "(not yet confirmed)."
)
USAGE_NOTES = [USAGE_WHAT, USAGE_CPU]


def _kib(n: int) -> str:
    return f"{n / 1024:.1f} MiB" if n >= 1024 else f"{n} KiB"


@addons_app.command("usage", short_help="Each addon's memory and CPU, as Battlehoned sampled them.")
@_handled
def addons_usage(
    root: RootOpt = None,
    flavor: FlavorOpt = None,
    json_out: JsonOpt = False,
    notes_out: NotesOpt = False,
) -> None:
    """Each addon's memory, and CPU where the game's scriptProfile setting
    was on, from the newest samples Battlehoned, the Lab's own addon, took on any
    character of this game version, heaviest first. Reads only.

    \f
    JSON: AddonsUsageReport."""
    _, chosen, lay = _open(root, flavor)
    usage = addonruntime.usage_of(labaddon.survey(lay).characters)
    if json_out:
        _emit(AddonsUsageReport(flavor_folder=chosen.folder, usage=usage, notes=list(USAGE_NOTES)))
        return
    caveat = None
    if not usage.addons:
        _say("No addon samples kept.")
        caveat = (
            "Type /battlehoned resources on in the game, play a few minutes out of combat, and log "
            "out or type /reload."
            if not usage.on
            else "The sampling is on; the game writes the samples at the next logout or /reload."
        )
    else:
        _say(
            f"{_plural(len(usage.addons), 'addon')} on {usage.character}, "
            f"{_plural(usage.samples, 'sample')} to {_seen_at(usage.last_at)}:"
        )
        for row in usage.addons:
            bits = [f"  {row.name}: {_kib(row.kib)} (peak {_kib(row.peak_kib)})"]
            if row.cpu_ms_per_minute is not None:
                bits.append(f"CPU {row.cpu_ms_per_minute} ms a minute")
            _say(", ".join(bits))
        if usage.cpu == "on" and usage.cpu_absent:
            caveat = "CPU was not sampled: this game gives addons no CPU figures."
        elif usage.cpu == "off":
            caveat = "CPU was not sampled: the game's scriptProfile setting was off."
        elif usage.cpu is None:
            caveat = "Whether CPU could be sampled is not known: the setting could not be read."
    _say_notes(USAGE_NOTES, notes_out, caveat)
