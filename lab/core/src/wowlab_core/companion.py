"""The background companion's loop (M26-30, ADR-0050 decisions 2, 6 and 9).

The companion watches the combat logs and sends what a finished (or still
running) match gives through `wowlab sync`'s own code path, so the opt-in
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
  the final one because `wowlab sync` remembers what the site has.
- Pause is the sync state's own switch (`wowlab sync pause`), read at each
  tick, so the tray's Pause and the command agree. While paused no pass runs.
- Plans queued on the site (ADR-0054) are fetched and applied by
  `plans_pass`, the CLI's own, every `PLANS_EVERY` seconds and on Sync now,
  with no question asked: the button pressed on the site is the player's
  yes. Pause holds them as it holds sending; the pass itself leaves them
  waiting while the game runs.
- It never listens on a socket: it makes no network call itself, and the
  passes' only requests are the site's, made by `wowlab_core.sync`.

Cost bound: a provisional pass starts only when the logs changed since the
last pass began, and no sooner than the longer of `PROVISIONAL_EVERY` and 2.5
times the last pass's duration after that pass ended, so passes use under
about 40% of one core however large the logs are; the final pass after quiet
runs once per change. A pass is `wowlab sync`'s, which reads the recent logs.

The tray icon is a separate layer, `wowlab_core.tray` (ADR-0053), that calls
`pause`, `resume`, `sync_now`, `open_site` and `quit` (`Controls`).
"""

from __future__ import annotations

import threading
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from pathlib import Path

from wowlab_core import combatlog, longpath
from wowlab_core.errors import WowlabError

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

Fingerprint = tuple[tuple[str, int, int], ...]


def fingerprint(folders: Sequence[Path]) -> Fingerprint:
    """The name, size and modification time of every combat log in `folders`.
    Reads metadata only; a folder that is gone counts as empty."""
    seen: list[tuple[str, int, int]] = []
    for folder in folders:
        try:
            logs = combatlog.find_logs(folder)
        except (OSError, WowlabError):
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
    open_site: Callable[[], None] | None = lambda: None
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
    _now_wanted: threading.Event = field(default_factory=threading.Event, init=False)
    _quit: threading.Event = field(default_factory=threading.Event, init=False)

    def controls(self) -> Controls:
        return Controls(
            pause=lambda: self.set_paused(True),
            resume=lambda: self.set_paused(False),
            sync_now=self.sync_now,
            open_site=self.open_site,
            quit=self.quit,
        )

    def sync_now(self) -> None:
        """Ask for a pass at the next tick (ignored while paused)."""
        self._now_wanted.set()

    def quit(self) -> None:
        self._quit.set()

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
            if why == "sync now":
                self.say("Sync now: done.")

    def _plans(self, now: float) -> None:
        """Fetch and apply the site's plans, if it is time (or Sync now)."""
        if self.plans_pass is None:
            return
        self._plans_at = now + self.plans_every
        try:
            result = self.plans_pass()
        except Exception as exc:  # a long-lived loop: one bad pass is not the end
            result = PassResult(message="No plan was applied: {}", values=(exc,), retry=True)
        if result.message:
            self.say(result.message, *result.values)
        if result.stop:
            self._quit.set()
        elif result.retry:
            self._plans_at = self.clock() + max(self.plans_every, RETRY_FIRST)

    def tick(self) -> None:
        """One look at the logs and the clock: run a pass if one is due."""
        now = self.clock()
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
        if wanted or now >= self._plans_at:
            self._plans(now)
            if self._quit.is_set():
                return
        if now < self._retry_at and not wanted:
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
                self.sleep(self.poll)
        except KeyboardInterrupt:
            self._quit.set()
