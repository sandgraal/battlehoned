"""M25-23: addon errors and resource use (Diagnostics.lua; ADR-0047).

Nothing here runs Lua (L3). Three parts:

1. Source pins. The error handler is pinned token for token (it runs outside
   every section, on every Lua error in the client); the functions that
   decide what is kept are pinned by the SHA-256 of their rendered tokens.
   Any edit to one fails here until the pin, and the model below, change.
2. A stub client. `Errors` is a line-for-line Python model of the pinned
   `queue`, `drain`, `keep` and `dropOldest`, and of the handler over a stub
   `previous` handler; each scenario of the ticket is played through it: the
   chain, a repeat, the caps, a cut stack, a full queue, a pause, a switch
   off, a secret error.
3. Static rules: the bounds match the Lab's reader, the sampler reads only
   out of combat and never sets a setting, CPU is asked only when
   `scriptProfile` was on, and the slash commands are wired in Core.lua.

The model proves the code as pinned; whether the client behaves as the stub
does (`debugstack(2)`, BugGrabber's hold on the handler, `GetAddOnCPUUsage`)
is [verify] until the owner's run (M25-O1), as the README says.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from pathlib import Path

import test_lab_addon as g

from wowlab_core import labaddon

DIAG = g.ADDON / "Diagnostics.lua"
CORE = g.ADDON / "Core.lua"


def _flow(path: Path) -> g._Flow:
    return g._Flow(path, g._tokens(path))


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


# ─── 1. pins ────────────────────────────────────────────────────────────────

# The handler, as handed to the client: the stack, the queue, then always the
# handler it replaced, with the same arguments.
HANDLER = (
    "pcall ( seterrorhandler , function ( ... ) local stack = nil "
    'if type ( debugstack ) == "function" then '
    "local okStack , trace = pcall ( debugstack , 2 ) if okStack then stack = trace end end "
    "queue ( ( ... ) , stack ) if previous then return previous ( ... ) end end )"
)
# What the handler calls: it cannot raise (the cuts go through pcall).
QUEUE = (
    "function queue ( message , stack ) if store . paused or ns . state [ ERRORS ] ~= store "
    "then return end local text , trace = nil , nil "
    'if type ( message ) == "string" then local ok , cut = pcall ( string . sub , message , 1 , '
    'MAX_MESSAGE + 1 ) if ok and type ( cut ) == "string" then text = cut end end '
    'if type ( stack ) == "string" then local ok , cut = pcall ( string . sub , stack , 1 , '
    'MAX_STACK + 1 ) if ok and type ( cut ) == "string" then trace = cut end end '
    "local now = time ( ) local last = pending [ # pending ] "
    "if last and last [ 1 ] == text and last [ 2 ] == trace then "
    "last [ 4 ] = last [ 4 ] + 1 last [ 5 ] = now "
    "elseif # pending < MAX_PENDING then pending [ # pending + 1 ] = { text , trace , now , 1 } "
    "else missed = missed + 1 end end"
)
HASHED = {
    "install": "5fa3d5cc321cc3a0a8d8a4dc62ae1e6e4e6980adc6f54cc4e5feae5314c39530",
    "keep": "3aeef9e6bb516f4933b8b774930c35c10520b6886e972c409f52651065a660d8",
    "drain": "5a3ab3d38c6c55ee7e10318edb1c27e705ab2992c8e39f6db0553d171caa860a",
    "dropOldest": "f1efb20aac7f2eefdf2223ae775b06f3150710eeb661f20bb50a9326a33dd3c2",
    "folderIn": "3ff963907a18bab9768391b8216adb2e2f4824d192b4e2cb0b4900c69412ba6d",
    "remember": "385399d03f81f29cbbc98f06b7da92344d7d7b0d1c416d36f40c3e1dad1b6679",
    "secret": "9cde226be0b2ed213234c9e4cca8c3eca512cd7bea8d7cdb60578c98dc35f537",  # gitleaks:allow
    "sample": "c1825271b05d422ed63fe991251826b4dbb4ffca5c9e03b30e2ed45826909b1e",
    "trim": "544d81dd493cd44a3cc8cbda6d22989f2fa29876d839dfe2789abaf305d2be2b",
    "arm": "67ba9bd619f346b061fb024a8f984caf6edd42ac68bef1bcef2a0b2b24a63284",
}
BOUNDS = {
    "MAX_ERRORS": labaddon.ERROR_LIMIT,
    "MAX_STACK": labaddon.ERROR_STACK_LIMIT,
    "MAX_MESSAGE": labaddon.ERROR_MESSAGE_LIMIT,
    "MAX_ADDON_NAME": labaddon.ADDON_FOLDER_LIMIT,
    "MAX_SAMPLES": labaddon.SAMPLE_LIMIT,
    "MAX_ADDONS": labaddon.SAMPLED_ADDON_LIMIT,
    "SAMPLE_SECONDS": 60,
    "MAX_PENDING": 100,
}


def pin_problems(path: Path = DIAG) -> list[str]:
    """Why Diagnostics.lua (or an edited copy) is not the pinned one."""
    flow = _flow(path)
    rendered = g._render(flow.tokens)
    problems = []
    if rendered.count(HANDLER) != 1:
        problems.append("the error handler is not the pinned one")
    if g._body(flow, "queue") != QUEUE:
        problems.append("queue is not the pinned one")
    for label, digest in HASHED.items():
        if _sha(g._body(flow, label)) != digest:
            problems.append(f"{label} changed: update its pin and the model")
    for name, value in BOUNDS.items():
        if f"local {name} = {value}" not in rendered:
            problems.append(f"{name} is not {value}")
    return problems


def test_the_sources_are_the_pinned_ones() -> None:
    assert pin_problems() == []


def test_an_edited_handler_fails_its_pin_constructed(tmp_path: Path) -> None:
    text = DIAG.read_text(encoding="utf-8")
    edited = tmp_path / "Diagnostics.lua"
    edited.write_text(
        text.replace(
            "        if previous then\n            return previous(...)\n",
            "        if false then\n            return previous(...)\n",
            1,
        ),
        encoding="utf-8",
    )
    assert "the error handler is not the pinned one" in pin_problems(edited)


def test_the_handler_always_hands_the_error_on_last() -> None:
    """`previous(...)` is the handler's last statement, with every argument;
    nothing between the stack and it can raise into the client (debugstack
    through pcall, queue cannot raise)."""
    body = HANDLER
    assert body.endswith("if previous then return previous ( ... ) end end )")
    assert body.count("pcall ( debugstack , 2 )") == 1
    assert "pcall ( string . sub" in QUEUE and "string . sub ( message" not in QUEUE


# ─── 2. a stub client ───────────────────────────────────────────────────────


MAX_ERRORS = BOUNDS["MAX_ERRORS"]
MAX_STACK = BOUNDS["MAX_STACK"]
MAX_MESSAGE = BOUNDS["MAX_MESSAGE"]
MAX_PENDING = BOUNDS["MAX_PENDING"]
NOT_TEXT = "(an error value that is not text)"


@dataclass
class Secret:
    """A value the stub client's issecretvalue calls secret."""

    text: str


@dataclass
class Errors:
    """Diagnostics.lua's errors half over a stub client: `previous` is the
    handler it replaced (it records what it was handed), `now` the clock."""

    now: int = 1_000
    paused: bool = False
    switched_off: bool = False
    installed: bool = True
    store: dict[str, object] = field(default_factory=lambda: {"seen": 0, "dropped": 0, "list": []})
    pending: list[list[object]] = field(default_factory=list)
    missed: int = 0
    by_message: dict[object, dict[object, dict[str, object]]] = field(default_factory=dict)
    handed_on: list[tuple[object, ...]] = field(default_factory=list)

    def previous(self, *args: object) -> str:
        self.handed_on.append(args)
        return "previous's answer"

    # The handler literal.
    def handler(self, *args: object, stack: object = None) -> object:
        self.queue(args[0] if args else None, stack)
        return self.previous(*args)

    def queue(self, message: object, stack: object) -> None:
        if self.paused or self.switched_off:
            return
        text = message[: MAX_MESSAGE + 1] if isinstance(message, str) else None
        if isinstance(message, Secret):
            text = message  # string.sub of a secret is secret
        trace = stack[: MAX_STACK + 1] if isinstance(stack, str) else None
        last = self.pending[-1] if self.pending else None
        if last and last[0] == text and last[1] == trace:
            last[3] = int(str(last[3])) + 1
            if len(last) == 4:
                last.append(self.now)
            else:
                last[4] = self.now
        elif len(self.pending) < MAX_PENDING:
            self.pending.append([text, trace, self.now, 1])
        else:
            self.missed += 1

    @staticmethod
    def secret(value: object) -> bool:
        return isinstance(value, Secret)

    def drop_oldest(self) -> None:
        kept = self.store["list"]
        assert isinstance(kept, list)
        oldest, at = None, 0
        for i, entry in enumerate(kept):
            last = entry["last_seen"] if isinstance(entry["last_seen"], int) else 0
            if oldest is None or last < at:
                oldest, at = i, last
        if oldest is not None:
            entry = kept.pop(oldest)
            self.by_message.get(entry["message"], {}).pop(entry.get("stack") or "", None)
            self.store["dropped"] = int(str(self.store["dropped"])) + 1

    def keep(self, message: object, stack: object, first: int, last: int, count: int) -> None:
        self.store["seen"] = int(str(self.store["seen"])) + count
        if self.secret(message) or self.secret(stack):
            self.store["secret"] = int(str(self.store.get("secret") or 0)) + count
            return
        text = message[:MAX_MESSAGE] if isinstance(message, str) else NOT_TEXT
        trace = stack[:MAX_STACK] if isinstance(stack, str) else None
        clipped = (isinstance(message, str) and len(message) > MAX_MESSAGE) or (
            isinstance(stack, str) and len(stack) > MAX_STACK
        )
        known = self.by_message.get(text, {}).get(trace or "")
        if known:
            known["count"] = int(str(known["count"])) + count
            known["last_seen"] = last
            return
        kept = self.store["list"]
        assert isinstance(kept, list)
        if len(kept) >= MAX_ERRORS:
            self.drop_oldest()
        entry: dict[str, object] = {
            "message": text,
            "stack": trace,
            "count": count,
            "first_seen": first,
            "last_seen": last,
            "clipped": clipped or None,
        }
        kept.append(entry)
        self.by_message.setdefault(text, {})[trace or ""] = entry

    def drain(self) -> None:
        queued, self.pending = self.pending, []
        for item in queued:
            last = item[4] if len(item) > 4 else item[2]
            self.keep(item[0], item[1], int(str(item[2])), int(str(last)), int(str(item[3])))
        if self.missed:
            self.store["missed"] = int(str(self.store.get("missed") or 0)) + self.missed
            self.store["seen"] = int(str(self.store["seen"])) + self.missed
            self.missed = 0

    @property
    def kept(self) -> list[dict[str, object]]:
        kept = self.store["list"]
        assert isinstance(kept, list)
        return kept


def test_every_error_is_handed_on_with_its_arguments() -> None:
    e = Errors()
    assert e.handler("boom", "extra", stack="s") == "previous's answer"
    e.paused = True
    e.handler("while paused", stack="s")
    e.paused, e.switched_off = False, True
    e.handler("while off", stack="s")
    assert e.handed_on == [("boom", "extra"), ("while paused",), ("while off",)]
    e.drain()
    assert [x["message"] for x in e.kept] == ["boom"]  # paused and off: nothing kept


def test_a_repeat_is_counted_once_with_first_and_last_seen() -> None:
    e = Errors()
    for t in (10, 20, 30):
        e.now = t
        e.handler("Interface/AddOns/A/a.lua:1: x", stack="st")
    e.now = 40
    e.handler("Interface/AddOns/A/a.lua:1: x", stack="other caller")
    e.drain()
    e.now = 50
    e.handler("Interface/AddOns/A/a.lua:1: x", stack="st")
    e.drain()
    assert [(x["count"], x["first_seen"], x["last_seen"]) for x in e.kept] == [
        (4, 10, 50),
        (1, 40, 40),
    ]
    assert e.store["seen"] == 5


def test_the_cap_drops_the_one_seen_longest_ago() -> None:
    e = Errors()
    for i in range(MAX_ERRORS):
        e.now = 1000 + i
        e.handler(f"error {i}", stack="s")
        e.drain()
    e.now = 5000
    e.handler("error 0", stack="s")  # seen again: now the newest
    e.drain()
    e.handler("one more", stack="s")
    e.drain()
    messages = [x["message"] for x in e.kept]
    assert len(messages) == MAX_ERRORS and "error 1" not in messages
    assert "error 0" in messages and "one more" in messages
    assert e.store["dropped"] == 1


def test_a_long_message_and_stack_are_cut_and_flagged() -> None:
    e = Errors()
    e.handler("m" * (MAX_MESSAGE * 3), stack="s" * (MAX_STACK * 3))
    e.drain()
    [entry] = e.kept
    assert len(str(entry["message"])) == MAX_MESSAGE and len(str(entry["stack"])) == MAX_STACK
    assert entry["clipped"] is True


def test_a_full_queue_counts_what_it_could_not_keep() -> None:
    e = Errors()
    for i in range(MAX_PENDING + 7):
        e.handler(f"distinct {i}", stack="s")
    assert len(e.pending) == MAX_PENDING and e.missed == 7
    e.drain()
    assert e.store["missed"] == 7 and e.store["seen"] == MAX_PENDING + 7


def test_a_secret_error_is_counted_and_not_kept() -> None:
    e = Errors()
    e.handler(Secret("hidden"), stack="s")
    e.drain()
    assert e.kept == [] and e.store["secret"] == 1 and e.store["seen"] == 1


def test_a_value_that_is_not_text_is_kept_under_a_fixed_message() -> None:
    e = Errors()
    e.handler({"a": "table"}, stack=None)
    e.drain()
    assert [x["message"] for x in e.kept] == [NOT_TEXT]


# ─── 3. static rules ────────────────────────────────────────────────────────


def test_the_sampler_reads_only_out_of_combat_and_sets_nothing() -> None:
    flow = _flow(DIAG)
    sample = g._body(flow, "sample")
    assert sample.startswith("function sample ( ) if inCombatNow ( ) then return end")
    rendered = g._render(flow.tokens)
    for word in ("SetCVar", "C_CVar . SetCVar", "ConsoleExec", "SendChatMessage"):
        assert word not in rendered, word
    # CPU only when scriptProfile was on at the session's first sample.
    assert 'local cpu = usage . cpu == "on" and type ( GetAddOnCPUUsage ) == "function"' in sample
    assert sample.count("GetAddOnCPUUsage , i") == 1
    assert 'if cpu and type ( row . cpu_ms ) == "table" then' in sample
    assert '"scriptProfile"' in g._body(flow, "profiling")


def test_the_handler_is_set_only_by_the_errors_gather() -> None:
    flow = _flow(DIAG)
    t = flow.tokens
    calls = [
        flow.label_at(i)
        for i, x in enumerate(t)
        if x.text == "install" and t[i + 1].text == "(" and t[i - 1].text != "function"
    ]
    # The errors spec's gather literal (the only one in the file that calls it).
    assert calls == ["gather"], calls
    spec = g._render(t)
    errors_spec = spec[spec.index("ns . Section ( { key = ERRORS") :]
    errors_spec = errors_spec[: errors_spec.index("ns . Section (", 5)]
    assert (
        "gather = function ( ) install ( ) stillSet ( ) drain ( ) return store end" in errors_spec
    )


def test_core_hands_the_two_commands_on() -> None:
    slash = g._body(_flow(CORE), "WOWLAB")
    assert 'elseif command == "errors" or command == "resources" then' in slash
    assert "ns . ErrorsCommand ( key )" in slash
    assert (
        'elseif ns . ResourcesCommand ( key ) then wake ( "resources" , "PLAYER_REGEN_ENABLED" )'
        in slash
    )
