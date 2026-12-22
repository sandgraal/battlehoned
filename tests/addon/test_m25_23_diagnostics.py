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

from battlehoned import labaddon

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
    "pcall ( queue , ( ... ) , stack ) if previous then return previous ( ... ) end end )"
)
# What the handler calls, through pcall: the secret test first, before any
# cut or comparison touches the value.
QUEUE = (
    "function queue ( message , stack ) if store . paused or ns . state [ ERRORS ] ~= store "
    "then return end local text , trace = nil , nil "
    'if type ( issecretvalue ) == "function" then '
    "local okMessage , hiddenMessage = pcall ( issecretvalue , message ) "
    "local okStack , hiddenStack = pcall ( issecretvalue , stack ) "
    "if not okMessage or hiddenMessage ~= false or not okStack or hiddenStack ~= false then "
    "text = SECRET end end "
    'if text == nil and type ( message ) == "string" then '
    "local ok , cut = pcall ( string . sub , message , 1 , MAX_MESSAGE + 1 ) "
    'if ok and type ( cut ) == "string" then text = cut end end '
    'if text ~= SECRET and type ( stack ) == "string" then '
    "local ok , cut = pcall ( string . sub , stack , 1 , MAX_STACK + 1 ) "
    'if ok and type ( cut ) == "string" then trace = cut end end '
    "local now = time ( ) local last = pending [ # pending ] "
    "if last and last [ 1 ] == text and last [ 2 ] == trace then "
    "last [ 4 ] = last [ 4 ] + 1 last [ 5 ] = now "
    "elseif # pending < MAX_PENDING then pending [ # pending + 1 ] = { text , trace , now , 1 } "
    "else missed = missed + 1 end end"
)
HASHED = {
    "install": "ce4f3643113285ff16641733dd08b197dc8282fbfe2baaceb0566308bfec9725",
    "keep": "5fc6abad9131d4416deebe461c23dfa5645480b228683b1f4f4e5a1147462740",
    "drain": "cd2788274b8097776280dc1353a26ac77364716f6e9e4f1ef5f7d93e2eb7b163",
    "dropOldest": "f1efb20aac7f2eefdf2223ae775b06f3150710eeb661f20bb50a9326a33dd3c2",
    "folderIn": "46743a8e0fc35d2cfe1441fee8ee6a24852a91d93037f400bb6e675a8442bc98",
    "remember": "385399d03f81f29cbbc98f06b7da92344d7d7b0d1c416d36f40c3e1dad1b6679",
    "secret": "9cde226be0b2ed213234c9e4cca8c3eca512cd7bea8d7cdb60578c98dc35f537",  # gitleaks:allow
    "sample": "137516c115343e6b96aeb6dd022f2feb084b32d7ef6273a29b37e26695e5ce70",
    "trim": "544d81dd493cd44a3cc8cbda6d22989f2fa29876d839dfe2789abaf305d2be2b",
    "arm": "72a1cf1a1eb6648ce3c15897fd3893a7d847e7ebeae3e977f076bcae54b53181",
    "cutText": "52047238b4a026e7b3149aff84f90f61a5b66db8cc03e04e7738a65dd8f7fbd6",
    "folderName": "38f18fa4eac0aa89bf3a5389efd5561f9ea6c532af693ea6d0225a8ecd3d8d44",
    "cutSaved": "59fc0414f1ee13975ba8323928d022d094883be04f19f5239bd3bc8b88ba6769",
    "savedFolderName": "e3eb31fd27df9317ec0e1c94c46a2502097f9b952445704c4e22ad9d769e9148",
    "carried": "5e5a9d11555e37eceaf2b4522c60d2bdf66de7a1fe71c72d8f97625d2f46a75c",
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
    and queue each through pcall), and queue tests for a secret before it
    cuts or compares."""
    body = HANDLER
    assert body.endswith("if previous then return previous ( ... ) end end )")
    assert body.count("pcall ( debugstack , 2 )") == 1
    assert body.count("pcall ( queue , ( ... ) , stack )") == 1
    assert "pcall ( string . sub" in QUEUE and "string . sub ( message" not in QUEUE
    assert QUEUE.index("pcall ( issecretvalue , message )") < QUEUE.index("string . sub")
    assert QUEUE.index("pcall ( issecretvalue , stack )") < QUEUE.index("last [ 1 ] == text")


# ─── 2. a stub client ───────────────────────────────────────────────────────


MAX_ERRORS = BOUNDS["MAX_ERRORS"]
MAX_STACK = BOUNDS["MAX_STACK"]
MAX_MESSAGE = BOUNDS["MAX_MESSAGE"]
MAX_PENDING = BOUNDS["MAX_PENDING"]
NOT_TEXT = "(an error value that is not text)"
EMPTY = "(empty message)"
SECRET = object()  # Diagnostics.lua's SECRET marker


def cut_text(text: str, limit: int) -> str:
    """cutText, over the UTF-8 bytes Lua sees."""
    data = text.encode("utf-8")
    n = len(data)
    if n > limit:
        n = limit
        i = limit
        while i > 0 and i > limit - 4:
            b = data[i - 1]
            if b < 128:
                break
            if b >= 192:
                need = 4 if b >= 240 else (3 if b >= 224 else 2)
                if limit - i + 1 < need:
                    n = i - 1
                break
            i -= 1
    return data[:n].decode("utf-8")


def folder_name(name: object) -> str | None:
    """folderName: printable folder names only, cut on a character boundary."""
    if not isinstance(name, str) or name == "":
        return None
    if any(ord(c) < 32 or c in "/\\:\x7f" or 0x80 <= ord(c) <= 0x9F for c in name):
        return None
    return cut_text(name, BOUNDS["MAX_ADDON_NAME"])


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
        text: object = None
        trace = None
        if self.secret(message) or self.secret(stack):
            text = SECRET  # tested first; nothing else touches it
        elif isinstance(message, str):
            text = message[: MAX_MESSAGE + 1]
        if text is not SECRET and isinstance(stack, str):
            trace = stack[: MAX_STACK + 1]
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
        if message is SECRET or self.secret(message) or self.secret(stack):
            self.store["secret"] = int(str(self.store.get("secret") or 0)) + count
            return
        text = NOT_TEXT
        if message == "":
            text = EMPTY
        elif isinstance(message, str):
            text = cut_text(message, MAX_MESSAGE)
        trace = cut_text(stack, MAX_STACK) if isinstance(stack, str) and stack else None
        clipped = (isinstance(message, str) and len(message.encode()) > MAX_MESSAGE) or (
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

    def clear(self) -> None:
        """`/battlehoned errors clear`: the record, the queue, its missed count and
        the index, all at once."""
        self.pending, self.missed, self.by_message = [], 0, {}
        self.store.update({"list": [], "seen": 0, "dropped": 0})
        self.store.pop("missed", None)
        self.store.pop("secret", None)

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


def test_a_secret_stack_is_counted_and_not_kept() -> None:
    e = Errors()
    e.handler("plain", stack=Secret("hidden"))
    e.drain()
    assert e.kept == [] and e.store["secret"] == 1


def test_an_empty_message_and_stack_are_kept_readably() -> None:
    e = Errors()
    e.handler("", stack="")
    e.drain()
    assert [(x["message"], x["stack"]) for x in e.kept] == [(EMPTY, None)]


def test_cuts_never_split_a_character() -> None:
    # A three-byte character straddling the limit is left out whole.
    assert cut_text("ab€", 4) == "ab"
    assert cut_text("ab€", 5) == "ab€"
    assert cut_text("é" * 40, 64) == "é" * 32
    assert cut_text("a" * 70, 64) == "a" * 64
    e = Errors()
    e.handler("x" * (MAX_MESSAGE - 1) + "€", stack=None)
    e.drain()
    assert e.kept[0]["message"] == "x" * (MAX_MESSAGE - 1) and e.kept[0]["clipped"]


def test_folder_names_are_printable_and_cut_whole() -> None:
    assert folder_name("WeakAuras") == "WeakAuras"
    assert folder_name("Bad\x07Name") is None
    assert folder_name("Next\x85Line") is None  # U+0085, a C1 control
    assert folder_name("") is None
    assert folder_name("é" * 40) == "é" * 32
    flow = _flow(DIAG)
    body = g._body(flow, "folderName")
    assert 'string . find ( name , "[%c/\\:]" )' in body
    assert 'string . find ( name , "\u00c2[\x80-\x9f]" )' in body
    # The carries clean what an older build saved the same way.
    assert (
        g._body(flow, "savedFolderName")
        .replace("savedFolderName", "folderName")
        .replace("cutSaved", "cutText")
        == body
    )
    assert g._body(flow, "cutSaved").replace("cutSaved", "cutText") == g._body(flow, "cutText")


def test_an_error_queued_after_a_clear_survives_the_next_drain() -> None:
    e = Errors()
    e.handler("before", stack="s")
    e.clear()
    e.handler("after", stack="s")
    e.drain()
    assert [x["message"] for x in e.kept] == ["after"]
    assert e.store["seen"] == 1
    # The source does it the same way: the clear resets the queue at once,
    # and the drain no longer throws a queue away.
    flow = _flow(DIAG)
    command = g._body(flow, "ns.ErrorsCommand")
    assert (
        'elseif word == "clear" then pending = { } missed = 0 byMessage = { } store . list = { }'
        in command
    )
    assert "cleared" not in g._body(flow, "drain")
    assert "pending = { }" in g._body(flow, "drain")  # the drain's own swap only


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


def test_the_handler_is_set_at_addon_loaded_by_the_errors_carry() -> None:
    """The carry sets it, after reading `paused`, and returns the live record
    whether or not anything was saved; the gather sets it only after
    `/battlehoned errors on` (install does nothing once installed)."""
    flow = _flow(DIAG)
    t = flow.tokens
    calls = [
        flow.label_at(i)
        for i, x in enumerate(t)
        if x.text == "install" and t[i + 1].text == "(" and t[i - 1].text != "function"
    ]
    assert sorted(calls) == ["carry", "carry", "gather"], calls
    rendered = g._render(t)
    spec = rendered[rendered.index("ns . Section ( { key = ERRORS") :]
    spec = spec[: spec.index("ns . Section (", 5)]
    assert (
        'if type ( r ) ~= "table" or type ( r . absent ) ~= "nil" then install ( ) return store end'
        in spec
    )
    assert spec.index("if r . paused == true then store . paused = true end") < spec.rindex(
        "install ( ) return store end , gather"
    )
    assert "gather = function ( ) install ( ) stillSet ( ) drain ( ) return store end" in spec
    assert g._body(flow, "install").startswith(
        "function install ( ) if installed or store . paused then return end installed = true"
    )


def test_a_refused_handler_is_said_plainly() -> None:
    rendered = g._render(_flow(DIAG).tokens)
    assert (
        'local REFUSED = "another addon (BugGrabber, if installed) keeps the error handler; '
        'Battlehoned records no " .. "errors this session; that addon still shows them."'
    ) in rendered
    assert 'store . handler = "refused" previous = nil ns . Say ( REFUSED )' in rendered
    assert rendered.count('if store . handler == "refused" then ns . Say ( REFUSED ) end') == 2


def test_the_cost_is_said_when_sampling_is_turned_on() -> None:
    flow = _flow(DIAG)
    rendered = g._render(flow.tokens)
    assert (
        'scriptProfile on, which " .. "costs frame rate while on; turn it off with /console scriptProfile 0 and a /reload.'
        in rendered
    )
    assert "each memory sample may cause a brief stutter" in rendered
    assert "ns . Say ( COST )" in g._body(flow, "ns.ResourcesCommand")


def test_a_timer_dropped_in_combat_does_not_stop_sampling() -> None:
    """arm asks again once SAMPLE_SECONDS have passed since the last ask (a
    timer that ended in combat was dropped); a timer that ends before its
    time is an older one and is ignored."""
    flow = _flow(DIAG)
    arm = g._body(flow, "arm")
    assert "if armedAt and now and now < armedAt + SAMPLE_SECONDS then return end" in arm
    rendered = g._render(flow.tokens)
    assert (
        "if not armedAt or not now or now < armedAt + SAMPLE_SECONDS - 1 then return usage end "
        "armedAt = nil sample ( ) end arm ( )"
    ) in rendered


def test_core_s_logout_write_runs_before_the_errors_logout_drain() -> None:
    """The logout save depends on the handler order: Core.lua's own
    PLAYER_LOGOUT handler is registered when Core.lua loads (it is the TOC's
    first file), every section's at ADDON_LOADED through `listen`, and the
    dispatcher calls an event's handlers in the order they were added. So
    `ns.Write` puts the errors record into BattlehonedCharDB first and the
    section's drain adds to that same table after."""
    toc = (g.ADDON / "Battlehoned.toc").read_text(encoding="utf-8").splitlines()
    files = [line for line in toc if line.endswith(".lua")]
    assert files[0] == "Core.lua" and files.index("Diagnostics.lua") > 0
    core = _flow(CORE)
    rendered = g._render(core.tokens)
    assert 'ns . On ( "PLAYER_LOGOUT" , function ( )' in rendered
    [at] = [
        i
        for i, x in enumerate(core.tokens)
        if x.text == "PLAYER_LOGOUT" and core.tokens[i - 2].text == "On"
    ]
    assert core.label_at(at) == g._TOP  # registered as Core.lua loads
    assert "list [ # list + 1 ] = fn" in g._body(core, "ns.On")
    assert "for _ , fn in ipairs ( list ) do fn ( event , ... ) end" in rendered
    assert "if not section . off then listen ( section ) end" in g._body(
        core, 'ns.On("ADDON_LOADED")'
    )
    spec = g._render(_flow(DIAG).tokens)
    assert 'events = { "PLAYER_ENTERING_WORLD" , "PLAYER_REGEN_ENABLED" , "PLAYER_LOGOUT" }' in spec


def test_core_hands_the_two_commands_on() -> None:
    slash = g._body(_flow(CORE), "BATTLEHONED")
    assert 'elseif command == "errors" or command == "resources" then' in slash
    assert "ns . ErrorsCommand ( key )" in slash
    assert (
        'elseif ns . ResourcesCommand ( key ) then wake ( "resources" , "PLAYER_REGEN_ENABLED" )'
        in slash
    )
