"""The companion's full pass (M30-10): the timing in `battlehoned.companion`.
Constructed: fingerprints are tuples the test changes, the game is a flag."""

from __future__ import annotations

from typing import Any

import pytest

from battlehoned import companion

pytestmark = pytest.mark.filterwarnings("ignore")


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


class Rig:
    def __init__(self, **kw: Any) -> None:
        self.clock = Clock()
        self.saved: companion.Fingerprint = (("Battlehoned.lua", 1, 1),)
        self.open: bool | None = True
        self.paused = False
        self.calls: list[str] = []
        self.said: list[str] = []
        self.full_result: list[companion.PassResult] = []
        self.requests_calls = 0
        self.log: companion.Fingerprint = (("log", 1, 1),)
        self.c = companion.Companion(
            watched=lambda: self.log,
            sync_pass=self._match,
            paused=lambda: self.paused,
            set_paused=lambda p: setattr(self, "paused", p),
            say=lambda line, *values: self.said.append(line.format(*values)),
            saved_watched=lambda: (self.saved, self.open),
            full_pass=self._full,
            requests_pass=self._requests,
            plans_pass=kw.get("plans_pass"),
            clock=self.clock,
        )

    def _match(self) -> companion.PassResult:
        self.calls.append("match")
        return companion.PassResult()

    def _full(self) -> companion.PassResult:
        self.calls.append("full")
        return self.full_result.pop(0) if self.full_result else companion.PassResult()

    def _requests(self) -> companion.PassResult:
        self.requests_calls += 1
        return companion.PassResult()

    def tick(self, seconds: float = 0.0) -> None:
        self.clock.now += seconds
        self.c.tick()

    def fulls(self) -> int:
        return self.calls.count("full")


def test_nothing_runs_while_the_game_is_open_and_one_pass_after_it_closes_constructed() -> None:
    r = Rig()
    r.tick()
    r.tick(60)
    assert r.fulls() == 0
    r.open = False
    r.tick()
    assert r.fulls() == 1  # the start check: nothing changed since the baseline, but it is due
    r.tick(60)
    assert r.fulls() == 1


def test_a_logout_that_changes_the_saved_data_is_sent_once_the_game_is_closed_constructed() -> None:
    r = Rig()
    r.open = False
    r.tick()
    assert r.fulls() == 1
    r.open = True
    r.saved = (("Battlehoned.lua", 2, 2),)  # a /reload: written, the game still open
    r.tick(5)
    r.tick(600)
    assert r.fulls() == 1  # never while the game runs
    r.open = False  # logout: the game writes once more and closes
    r.saved = (("Battlehoned.lua", 3, 3),)
    r.tick(1)
    assert r.fulls() == 1  # settling: the file changed a moment ago
    r.tick(companion.SAVED_SETTLE)
    assert r.fulls() == 2


def test_unchanged_data_is_not_run_again_constructed() -> None:
    r = Rig()
    r.open = False
    for _ in range(5):
        r.tick(60)
    assert r.fulls() == 1


def test_an_unknown_game_state_counts_as_running_constructed() -> None:
    r = Rig()
    r.open = None
    r.tick()
    r.tick(300)
    assert r.fulls() == 0


def test_paused_runs_nothing_and_resume_catches_up_constructed() -> None:
    r = Rig()
    r.open = False
    r.paused = True
    r.tick(60)
    assert r.fulls() == 0 and r.calls == []
    r.paused = False
    r.tick(60)
    assert r.fulls() == 1


def test_a_first_record_appearing_makes_the_data_due_constructed() -> None:
    r = Rig()
    r.open = False
    r.saved = ()  # a character with no record yet
    r.tick()
    assert r.fulls() == 1
    r.saved = (("Realm/Char/Battlehoned.lua", 9, 9),)  # the record appears after the first play
    r.tick(5)
    r.tick(companion.SAVED_SETTLE)
    assert r.fulls() == 2


def test_a_failed_full_pass_backs_off_and_stays_due_constructed() -> None:
    r = Rig()
    r.open = False
    r.full_result = [companion.PassResult(message="The site could not be reached.", retry=True)]
    r.tick()
    assert r.fulls() == 1
    r.tick(10)
    assert r.fulls() == 1  # backing off
    r.tick(companion.RETRY_FIRST)
    assert r.fulls() == 2
    r.tick(600)
    assert r.fulls() == 2  # done


def test_a_full_pass_that_raises_does_not_stop_the_match_pass_constructed() -> None:
    r = Rig()
    r.open = False

    def boom() -> companion.PassResult:
        raise RuntimeError("one report failed badly")

    r.c.full_pass = boom
    r.tick()
    r.log = (("log", 2, 2),)
    r.tick(60)
    assert "match" in r.calls
    assert any("one report failed badly" in line for line in r.said)


def test_a_stop_from_the_full_pass_ends_the_companion_constructed() -> None:
    r = Rig()
    r.open = False
    r.full_result = [companion.PassResult(message="Stopped.", stop=True)]
    r.tick()
    assert r.c.stopped


def test_sync_now_runs_the_full_pass_when_the_game_is_closed_constructed() -> None:
    r = Rig()
    r.open = False
    r.tick()
    assert r.fulls() == 1
    r.c.sync_now()
    r.tick(1)
    assert r.fulls() == 2 and r.calls.count("match") >= 1


def test_requests_are_answered_on_the_plans_timing_even_with_the_game_open_constructed() -> None:
    r = Rig()
    r.c.plans_pass = lambda: companion.PassResult()
    r.tick()
    r.tick(31)
    assert r.requests_calls >= 2 and r.fulls() == 0


def test_a_failing_requests_pass_does_not_block_plans_constructed() -> None:
    r = Rig()
    plans: list[int] = []

    def plans_pass() -> companion.PassResult:
        plans.append(1)
        return companion.PassResult()

    def bad() -> companion.PassResult:
        raise RuntimeError("requests broke")

    r.c.plans_pass = plans_pass
    r.c.requests_pass = bad
    r.tick()
    assert plans == [1] and any("requests broke" in line for line in r.said)


def test_no_saved_watch_means_no_full_pass_constructed() -> None:
    r = Rig()
    r.c.saved_watched = None
    r.tick()
    r.tick(300)
    assert r.fulls() == 0


# ─── after a plan (M31-11) ───────────────────────────────────────────────────


def _applying(results: list[companion.PassResult]) -> Rig:
    """A rig whose game is closed and whose start-up send is already done."""

    def plans() -> companion.PassResult:
        return results.pop(0) if results else companion.PassResult()

    r = Rig(plans_pass=plans)
    r.open = False
    held = results[:]
    results.clear()
    r.tick()
    results.extend(held)
    r.calls.clear()
    return r


APPLIED = companion.PassResult(applied=True)


def test_an_applied_plan_sends_once_in_the_same_pass_constructed() -> None:
    r = _applying([APPLIED])
    r.tick(companion.PLANS_EVERY)
    assert r.fulls() == 1
    r.tick(companion.PLANS_EVERY)
    r.tick(600)
    assert r.fulls() == 1


def test_no_plan_applied_sends_nothing_constructed() -> None:
    r = _applying([companion.PassResult(), companion.PassResult(retry=True)])
    for _ in range(4):
        r.tick(companion.PLANS_EVERY * 3)
    assert r.fulls() == 0


def test_a_plan_that_writes_the_saved_data_is_not_left_to_settle_constructed() -> None:
    r = _applying([APPLIED])
    r.saved = (("Battlehoned.lua", 2, 2),)  # the plan's own write
    r.tick(companion.PLANS_EVERY)
    assert r.fulls() == 1
    r.tick(companion.SAVED_SETTLE)
    assert r.fulls() == 1


def test_a_failed_send_after_a_plan_is_retried_constructed() -> None:
    r = _applying([APPLIED])
    r.full_result = [companion.PassResult(retry=True)]
    r.tick(companion.PLANS_EVERY)
    r.tick(companion.RETRY_FIRST - 1)
    assert r.fulls() == 1
    r.tick(1)
    assert r.fulls() == 2
    r.tick(companion.RETRY_CAP)
    assert r.fulls() == 2


def test_a_plan_applied_while_a_send_backs_off_goes_with_the_retry_constructed() -> None:
    r = _applying([])
    r.full_result = [companion.PassResult(retry=True)]
    r.c.sync_now()
    r.tick(1)
    assert r.fulls() == 1
    r.c.plans_pass = lambda: APPLIED
    r.tick(companion.PLANS_EVERY)
    assert r.fulls() == 1  # the backoff holds
    r.c.plans_pass = lambda: companion.PassResult()
    r.tick(companion.RETRY_FIRST)
    assert r.fulls() == 2


def test_with_the_game_started_the_send_waits_for_it_to_close_constructed() -> None:
    r = _applying([APPLIED])
    r.open = True
    r.tick(companion.PLANS_EVERY)
    assert r.fulls() == 0
    r.open = False
    r.tick(1)
    assert r.fulls() == 1


def test_pause_taken_while_plans_ran_keeps_the_send_due_constructed() -> None:
    r = _applying([])

    def pause_then_applied() -> companion.PassResult:
        r.paused = True
        return APPLIED

    r.c.plans_pass = pause_then_applied
    r.tick(companion.PLANS_EVERY)
    assert r.fulls() == 0
    r.c.plans_pass = lambda: companion.PassResult()
    r.paused = False
    r.tick(1)
    assert r.fulls() == 1
