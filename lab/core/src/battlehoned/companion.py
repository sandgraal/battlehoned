"""The background companion's loop (M26-30, ADR-0050 decisions 2, 6 and 9).

The companion watches the combat logs and sends what a finished (or still
running) match gives through `battlehoned sync`'s own code path, so the opt-in
scopes, the sync log, the redaction and the pause switch are the CLI's. This
module is the timing and the controls; it owns no network, no parser and no
file in an install:

- `fingerprint` reads the size and modification time of each combat log (a
  read, L1). A change is the log growing.
- `Companion.tick` decides, from the fingerprint and the clock, when to run
  a pass: a provisional one soon after the log first changes and then every
  `PROVISIONAL_EVERY` seconds while it keeps growing, and a final one once
  it has been quiet for `FLUSH_QUIET` seconds (the client flushes its buffer
  when a match ends or the player leaves). A pass is the `sync_pass` the
  caller gives; a match is sent as provisional first and replaces itself with
  the final one because `battlehoned sync` remembers what the site has.
- Pause is the sync state's own switch (`battlehoned sync pause`), read at each
  tick, so the tray's Pause and the command agree. While paused no pass runs.
- Plans queued on the site (ADR-0054) are fetched and applied by
  `plans_pass`, the CLI's own, every `PLANS_EVERY` seconds and on Sync now,
  with no question asked: the button pressed on the site is the player's
  yes. Pause holds them as it holds sending; the pass itself leaves them
  waiting while the game runs.
- After a plan is applied (`PassResult.applied`) the full pass is due at
  once, in the same tick (M31-11), so the site does not go on showing the
  state from before: the backups, the store check and whatever the plan
  changed. It is the same pass, so it sends only the opted-in scopes and only
  what differs from what the site has, waits for the game to be closed and
  is retried as any full pass is.
- A full pass the companion starts by itself builds only the reports something
  changed for (M31-29, `battlehoned.reportmemory`); one the player asked for
  (Sync now, an applied plan) builds them all.
- `full_retry`, when given, is asked while the game is closed whether
  something the full pass left out can be had now (M30-23: the item data
  after a failed download, or M30-28: one skipped for a running game); True
  makes the full pass due again.
- It never listens on a socket: it makes no network call itself, and the
  passes' requests are the site's (`battlehoned.sync`) and, after a game
  update, wago.tools' for the game data (`battlehoned.gamedata`).

Cost bound: a provisional pass starts only when the logs changed since the
last pass began, and no sooner than the longer of `PROVISIONAL_EVERY` and 2.5
times the last pass's duration after that pass ended, so passes use under
about 40% of one core however large the logs are; the final pass after quiet
runs once per change. A pass is `battlehoned sync`'s, which reads the recent logs.

The tray icon is a separate layer, `battlehoned.tray` (ADR-0053), that calls
`pause`, `resume`, `sync_now`, `open_site` and `ask_to_quit` (`Controls`).

Quitting (M31-26). The player's Quit is said at once (`ask_to_quit`) and then
takes effect at the next safe point: `tick` starts nothing more, and the
passes ask `stopped` between characters, packets, plans, read requests and
downloads. Nothing is cut off part way through a write, a plan or a request.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from pathlib import Path

from battlehoned import combatlog, longpath
from battlehoned.errors import BattlehonedError

# Seconds between provisional passes while a log keeps growing, and of quiet
# after which the log counts as flushed and the final pass runs. ADR-0050
# decision 2: provisional within about 60 s, final within about 5 minutes.
PROVISIONAL_EVERY = 15.0
FLUSH_QUIET = 45.0
# After a pass the site could not take, wait this long, doubling to the cap.
RETRY_FIRST = 60.0
RETRY_CAP = 900.0
# Seconds between fetches of the plans queued on the site (ADR-0054): one
# small outgoing request each, so a plan applies within about this long of
# the game closing.
PLANS_EVERY = 30.0
# Seconds a character's saved data must stay unchanged, with the game closed,
# before everything the player opted into is sent (M30-10). The game writes its
# SavedVariables at logout or /reload; building the reports is heavy, so it
# never runs while the game does.
SAVED_SETTLE = 20.0
# Seconds between looks at whether an idle companion may send now.
IDLE_RECHECK = 10.0

# The terminal line when the player asks the companion to quit (M31-26).
QUITTING = "Quitting: the companion finishes the step it is on, then closes."

Fingerprint = tuple[tuple[str, int, int], ...]


def fingerprint(folders: Sequence[Path]) -> Fingerprint:
    """The name, size and modification time of every combat log in `folders`.
    Reads metadata only; a folder that is gone counts as empty."""
    seen: list[tuple[str, int, int]] = []
    for folder in folders:
        try:
            logs = combatlog.find_logs(folder)
        except (OSError, BattlehonedError):
            continue
        for path in logs:
            try:
                st = longpath.stat(path)
            except OSError:
                continue
            seen.append((str(path), st.st_size, st.st_mtime_ns))
    return tuple(sorted(seen))


@dataclass(frozen=True)
class PassResult:
    """What one pass did: `sent` packets' worth of new items, and a line for
    the player. `stop` ends the companion (the login is gone: sending again
    would only fail), `retry` backs off (the site could not be reached)."""

    sent: bool = False
    message: str | None = None  # this module's own words, `{}` for each value
    values: tuple[object, ...] = ()  # text from elsewhere: never part of `message`
    stop: bool = False
    retry: bool = False
    applied: bool = False
    """A plan from the site was applied: the full pass is due (M31-11)."""
    idle: bool = False
    """Nothing may be sent yet (a login waits for its first yes): say so once,
    stay running, look again soon, and send by itself once it is given."""


@dataclass
class Controls:
    """What a tray (or any front end) may do; each is safe from any thread."""

    pause: Callable[[], None]
    resume: Callable[[], None]
    sync_now: Callable[[], None]
    open_site: Callable[[], None] | None
    """None when the web address is not known: it is not offered."""
    quit: Callable[[], None]


@dataclass
class Companion:
    """The loop's state. `watched` returns the current fingerprint,
    `sync_pass(matches_only)` runs one pass, `paused` and `set_paused` are the
    sync state's switch, `say` receives one line per event. `plans_pass`,
    when given, fetches and applies the site's plans."""

    watched: Callable[[], Fingerprint]
    sync_pass: Callable[[], PassResult]
    paused: Callable[[], bool]
    set_paused: Callable[[bool], None]
    say: Callable[..., None] = lambda _line, *_values: None
    plans_pass: Callable[[], PassResult] | None = None
    plans_every: float = PLANS_EVERY
    saved_watched: Callable[[], tuple[Fingerprint, bool | None]] | None = None
    """The fingerprint of the saved data of the opted-in characters, and
    whether the game runs (None: cannot be told, which counts as running)."""
    full_pass: Callable[[], PassResult] | None = None
    """Everything the player opted into (M30-10), run once the saved data has
    changed and settled with the game closed, and once at the start."""
    requests_pass: Callable[[], PassResult] | None = None
    """The site's read requests, answered on the plans' timing."""
    full_retry: Callable[[], bool] | None = None
    """True when the full pass is worth running again (M30-23)."""
    full_pass_asked: Callable[[], PassResult] | None = None
    """The full pass when the player asked for it (Sync now, an applied plan):
    it builds everything. None: `full_pass`."""
    new_look: Callable[[], None] = lambda: None
    """Called before the looks of a tick, so nothing of an earlier look, or
    from before the plans ran, is used."""
    status: Callable[[], str] | None = None
    """One line for the tray: what was last sent and when."""
    saved_settle: float = SAVED_SETTLE
    open_site: Callable[[], None] | None = lambda: None
    on_quit: Callable[[], None] = lambda: None
    """Called once, when the player asks to quit."""
    clock: Callable[[], float] = time.monotonic
    sleep: Callable[[float], None] = time.sleep
    poll: float = 2.0
    provisional_every: float = PROVISIONAL_EVERY
    flush_quiet: float = FLUSH_QUIET
    _last: Fingerprint | None = field(default=None, init=False)
    _passed: Fingerprint | None = field(default=None, init=False)
    _changed_at: float = field(default=0.0, init=False)
    _next_ok: float = field(default=0.0, init=False)
    _dirty: bool = field(default=False, init=False)
    _retry_at: float = field(default=0.0, init=False)
    _retry_wait: float = field(default=RETRY_FIRST, init=False)
    _was_paused: bool = field(default=False, init=False)
    _plans_at: float = field(default=0.0, init=False)
    _idle_told: bool = field(default=False, init=False)
    _saved_last: Fingerprint | None = field(default=None, init=False)
    _saved_dirty: bool = field(default=False, init=False)
    _saved_changed_at: float = field(default=0.0, init=False)
    _asked: bool = field(default=False, init=False)
    _now_wanted: threading.Event = field(default_factory=threading.Event, init=False)
    _quit: threading.Event = field(default_factory=threading.Event, init=False)

    def controls(self) -> Controls:
        return Controls(
            pause=lambda: self.set_paused(True),
            resume=lambda: self.set_paused(False),
            sync_now=self.sync_now,
            open_site=self.open_site,
            quit=self.ask_to_quit,
        )

    def sync_now(self) -> None:
        """Ask for a pass at the next tick (ignored while paused)."""
        self._now_wanted.set()

    def quit(self) -> None:
        self._quit.set()

    def ask_to_quit(self) -> None:
        """The player's Quit: `quit`, and say so, once."""
        if self._quit.is_set():
            return
        self._quit.set()
        self.on_quit()
        self.say(QUITTING)

    @property
    def stopped(self) -> bool:
        return self._quit.is_set()

    def _run(self, now: float, why: str) -> None:
        self._passed = self._last
        try:
            result = self.sync_pass()
        except Exception as exc:  # a long-lived loop: one bad pass is not the end
            result = PassResult(message="Nothing was sent: {}", values=(exc,), retry=True)
        end = self.clock()
        # The next provisional pass waits from this one's end, by at least
        # the interval and 2.5 times how long this one took, so the cost
        # stays under about 40% of a core however large the logs are.
        self._next_ok = end + max(self.provisional_every, 2.5 * (end - now))
        if result.idle:
            self._idle(end, result)
            self._passed = None  # the same log is sent once it may be
            self._dirty = True
            return
        self._idle_told = False
        if result.message:
            self.say(result.message, *result.values)
        if result.stop:
            self._quit.set()
        elif result.retry:
            self._retry_at = end + self._retry_wait
            self._retry_wait = min(self._retry_wait * 2, RETRY_CAP)
            self._passed = None  # try the same log again
            self._dirty = True
        else:
            self._retry_wait = RETRY_FIRST
            if why == "sync now" and not self._quit.is_set():
                self.say("Sync now: done.")

    def _idle(self, end: float, result: PassResult) -> None:
        """A pass that may not send yet: its line once, a look again soon."""
        if not self._idle_told and result.message:
            self.say(result.message, *result.values)
        self._idle_told = True
        self._retry_at = end + IDLE_RECHECK

    def _plans(self, now: float) -> bool:
        """Fetch and apply the site's plans and answer its read requests, if
        it is time (or Sync now). True when a plan was applied."""
        passes = [
            (name, fn)
            for name, fn in (
                ("No plan was applied: {}", self.plans_pass),
                ("No read request was answered: {}", self.requests_pass),
            )
            if fn is not None
        ]
        applied = False
        if not passes:
            return applied
        self._plans_at = now + self.plans_every
        for failed, fn in passes:
            if self._quit.is_set():
                break
            try:
                result = fn()
            except Exception as exc:  # a long-lived loop: one bad pass is not the end
                result = PassResult(message=failed, values=(exc,), retry=True)
            if result.message:
                self.say(result.message, *result.values)
            if result.applied:
                # Due until it is sent, whatever holds it back now.
                applied = self._saved_dirty = True
            if result.stop:
                self._quit.set()
                break
            if result.retry:
                self._plans_at = self.clock() + max(self.plans_every, RETRY_FIRST)
        self.new_look()  # they took time, and may have written
        return applied

    def _run_full(self) -> None:
        """Send everything opted into (M30-10); a failure backs off as a
        match pass does, and the saved data stays due."""
        assert self.full_pass is not None
        run = (self.full_pass_asked if self._asked else None) or self.full_pass
        try:
            result = run()
        except Exception as exc:  # a long-lived loop: one bad pass is not the end
            result = PassResult(message="Nothing was sent: {}", values=(exc,), retry=True)
        end = self.clock()
        if result.idle:
            self._idle(end, result)
            return
        self._idle_told = False
        if result.message:
            self.say(result.message, *result.values)
        if result.stop:
            self._quit.set()
        elif result.retry:
            self._retry_at = end + self._retry_wait
            self._retry_wait = min(self._retry_wait * 2, RETRY_CAP)
        else:
            self._saved_dirty = self._asked = False
            self._retry_wait = RETRY_FIRST

    def _saved(self, now: float, wanted: bool) -> None:
        """Run the full pass when the saved data changed (or at the start, or
        when `wanted`: Sync now, or an applied plan), has stayed unchanged for
        `saved_settle` seconds and the game is closed."""
        if self.full_pass is None or self.saved_watched is None:
            return
        current, running = self.saved_watched()
        if self._saved_last is None:
            # The first look is the baseline: what changed while the companion
            # was off is sent at once, with no settling to wait for.
            self._saved_last = current
            self._saved_changed_at = now - self.saved_settle
            self._saved_dirty = True
        elif current != self._saved_last:
            self._saved_last = current
            self._saved_changed_at = now
            self._saved_dirty = True
        if self._quit.is_set():
            return
        if running is False and self.full_retry is not None:
            try:
                due = self.full_retry()
            except Exception as exc:  # a long-lived loop: one bad try is not the end
                self.say("Nothing was downloaded: {}", exc)
                due = False
            if due:
                self._saved_dirty = True
                self._saved_changed_at = now - self.saved_settle
        if wanted:
            self._saved_dirty = self._asked = True  # until it is sent
            self._saved_changed_at = min(self._saved_changed_at, now - self.saved_settle)
        if (
            not self._quit.is_set()  # asked while the download ran
            and self._saved_dirty
            and running is False
            and now - self._saved_changed_at >= self.saved_settle
        ):
            self._run_full()

    def tick(self) -> None:
        """One look at the logs and the clock: run a pass if one is due."""
        now = self.clock()
        self.new_look()
        paused = self.paused()
        if paused != self._was_paused:
            self._was_paused = paused
            self.say("Paused: nothing is sent or applied." if paused else "Resumed.")
        current = self.watched()
        if self._last is None:
            # The first look is the baseline: a pass at start sends what the
            # logs already hold (a match finished while the companion was off).
            self._last = current
            self._changed_at = now
            self._dirty = True
        elif current != self._last:
            self._last = current
            self._changed_at = now
            self._dirty = True
        wanted = self._now_wanted.is_set()
        if wanted:
            self._now_wanted.clear()
        if paused:
            if wanted:
                self.say("Paused: resume before syncing.")
            return
        applied = False
        if wanted or now >= self._plans_at:
            applied = self._plans(now)
            if self._quit.is_set():
                return
            if applied and self.paused():
                return  # paused while plans ran: the send stays due
        if now < self._retry_at and not wanted:
            return
        # An applied plan's writes are whole (the write gate), with the game
        # closed: there is nothing to wait for to settle.
        self._saved(now, wanted or applied)
        if self._quit.is_set():
            return
        if wanted:
            self._run(now, "sync now")
            return
        if not self._dirty:
            return
        quiet = now - self._changed_at >= self.flush_quiet
        growing = now >= self._next_ok
        if quiet:
            self._dirty = False
            if self._passed != self._last:
                self._run(now, "final")
        elif growing and self._passed != self._last:
            self._run(now, "provisional")

    def run(self) -> None:
        """Tick until `quit`. Control-C also ends it."""
        try:
            while not self._quit.is_set():
                self.tick()
                if not self._quit.is_set():
                    self.sleep(self.poll)
        except KeyboardInterrupt:
            self._quit.set()
