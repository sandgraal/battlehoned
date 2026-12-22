-- Intent (ADR-0047, M25-34): how often a cast the player starts ends in a
-- cast. Its own switch, `/wowlab intent on` (off by default; remembered).
--
-- While the switch is off nothing of its own is registered: no frame, no
-- event, no hook. Turned on, it makes one frame of its own and registers on
-- it UNIT_SPELLCAST_SENT, _SUCCEEDED, _FAILED, _FAILED_QUIET and
-- _INTERRUPTED for the unit "player" only (RegisterUnitEvent), and
-- UI_ERROR_MESSAGE. Turned off, the frame's events are all unregistered. It
-- hooks nothing and replaces nothing (no hooksecurefunc, no secure frame is
-- touched), so it cannot taint a button, a macro or a bar.
--
-- What it counts (docs/LAB_PLAN.md section 13.1 holds the same definitions).
-- The words are "attempts the game reported": every figure is something the
-- client's own cast events said, no more.
--   * BY SPELL ID, never by key, macro or action slot. The client names the
--     spell in each cast event and says nothing of which button or macro was
--     pressed, and learning that needs a hook on a secure function, which
--     this addon does not make. Casts from a macro, an addon, a shared key
--     or the client itself are counted like any other [verify: no event
--     tells them apart].
--   * An ATTEMPT is a cast the client sent (UNIT_SPELLCAST_SENT) that then
--     ended: SUCCEEDED, FAILED (or FAILED_QUIET), or INTERRUPTED, matched by
--     its cast GUID. An outcome with no earlier SENT is NOT counted, for
--     success and failure alike: an automatic cast the client repeats itself
--     (a wand, Auto Shot) or a press the client refuses before sending
--     cannot then add only failures. So a press the client refuses silently
--     is not seen [verify: which refusals send first].
--   * A SUCCESS is SUCCEEDED. A REFUSAL is FAILED or FAILED_QUIET. An
--     INTERRUPTION (moved, Esc, /stopcasting, an enemy's interrupt) is its
--     own count: the event does not say which [verify], and it is not a
--     refusal. A cast ends once: a repeated event for a finished cast GUID
--     adds nothing. A spell cast again before the first ends is a second
--     attempt of its own GUID.
--   * The REASON of a refusal is what UI_ERROR_MESSAGE showed within a
--     second before or after a FAILED [verify: which comes first; time() has
--     whole-second resolution, so "a second" is one or two]. FAILED_QUIET
--     shows nothing and never borrows a nearby message. The message text is
--     kept ONLY when it equals one of the client's own fixed failure
--     strings with nothing filled in (matched by value, so it works in every
--     language); any other text, a filled-in name for one, is never stored
--     and is counted as "other reason". The message's error type (a number)
--     is kept with it.
--
-- Saved as counts only: per spell, attempts, successes, refusals,
-- interruptions, the reasons with counts and the time() the spell was last
-- counted. Never a time per attempt, never a target, never a list of
-- attempts. Kept across sessions until `/wowlab intent clear`; the table the
-- file held is rebuilt once at ADDON_LOADED and is the one table written
-- back, so a kept count is never added into a new one twice (M25-72: this
-- section has a carry, so Core.lua's kept-record path leaves it alone, and a
-- short session writes back what it loaded).
--
-- Secret values (ADR-0026): the handler reads only the event's own payload,
-- never game state, so it is safe in combat; every payload value it uses is
-- tested with issecretvalue first, and an event with a secret value in it is
-- dropped and counted in `secret`. The target of a cast is never read. The
-- handler only queues; the section's gather turns the queue into counts at
-- the end of a fight, at loading screens, at logout and on a timer every
-- DRAIN_SECONDS out of combat. Events past the queue's room are counted in
-- `missed`; spells past the table's room in `dropped`.

local _, ns = ...

local INTENT = "intent"

-- Bounds.
local MAX_SPELLS = 200
local MAX_REASONS = 6
local MAX_REASON = 64
local MAX_PENDING = 32
local MAX_DONE = 16
local MAX_GUID = 128
local MAX_TEXT = 200
local MAX_COUNT = 1000000000
local MAX_QUEUE = 2000
local DRAIN_SECONDS = 60
local DRAIN_EVENT = "WOWLAB_INTENT_DRAIN"
-- Seconds a cast may stay sent without an outcome, and a message may belong
-- to a refusal. time() has whole seconds, so each is one more or less.
local PENDING_SECONDS = 30
local REASON_WINDOW = 1

local NO_REASON = "no reason given"
local OTHER_REASON = "other reason"

-- The live record, written back whole.
local store = { on = false, spells = {}, secret = 0, dropped = 0 }
-- Each spell's row by id; never saved.
local byId = {}
-- Casts sent and not yet over { guid, spell, at }; casts just over { guid }.
local pending = {}
local done = {}
-- The last message { text, type, at } and the last loud refusal { row, at,
-- text, type }, each so a message that comes after its refusal can be paired.
local lastMessage = nil
local lastRefusal = nil
-- The frame, made on the first `on`.
local watcher = nil
-- time() the drain timer was asked for.
local armedAt = nil
-- The client's fixed failure strings, built once.
local fixed = nil

-- `text` cut to at most MAX_REASON bytes on a character boundary; nil when
-- it holds a control byte (ASCII, or a C1 control as UTF-8) or is empty.
local function cutReason(text)
    if type(text) ~= "string" or text == "" or string.find(text, "%c") or string.find(text, "\194[\128-\159]") then
        return nil
    end
    local n = #text
    if n > MAX_REASON then
        n = MAX_REASON
        local i = n
        while i > 0 and i > MAX_REASON - 4 do
            local b = string.byte(text, i)
            if b < 128 then
                break
            end
            if b >= 192 then
                local need = b >= 240 and 4 or (b >= 224 and 3 or 2)
                if MAX_REASON - i + 1 < need then
                    n = i - 1
                end
                break
            end
            i = i - 1
        end
    end
    local cut = string.sub(text, 1, n)
    if cut == "" then
        return nil
    end
    return cut
end

-- The same for what the saved file holds (the carry): a copy, so a value the
-- client passed never reaches the carry's code.
local function cutSavedReason(text)
    if type(text) ~= "string" or text == "" or string.find(text, "%c") or string.find(text, "\194[\128-\159]") then
        return nil
    end
    local n = #text
    if n > MAX_REASON then
        n = MAX_REASON
        local i = n
        while i > 0 and i > MAX_REASON - 4 do
            local b = string.byte(text, i)
            if b < 128 then
                break
            end
            if b >= 192 then
                local need = b >= 240 and 4 or (b >= 224 and 3 or 2)
                if MAX_REASON - i + 1 < need then
                    n = i - 1
                end
                break
            end
            i = i - 1
        end
    end
    local cut = string.sub(text, 1, n)
    if cut == "" then
        return nil
    end
    return cut
end

local function count(value)
    if type(value) == "number" and value >= 0 and value <= MAX_COUNT and value == math.floor(value) then
        return value
    end
    return nil
end

local function addFixed(set, value)
    if type(value) ~= "string" or value == "" or string.find(value, "%%") then
        return
    end
    set[value] = true
end

-- The client's own fixed failure strings, in the client's language, each
-- with nothing filled in (a string with a placeholder is left out). A
-- message is kept only when it equals one of them.
local function fixedTexts()
    if fixed then
        return fixed
    end
    local set = {}
    addFixed(set, ns.String(SPELL_FAILED_OUT_OF_RANGE))
    addFixed(set, ns.String(SPELL_FAILED_NOT_READY))
    addFixed(set, ns.String(ERR_SPELL_COOLDOWN))
    addFixed(set, ns.String(SPELL_FAILED_LINE_OF_SIGHT))
    addFixed(set, ns.String(SPELL_FAILED_MOVING))
    addFixed(set, ns.String(SPELL_FAILED_UNIT_NOT_INFRONT))
    addFixed(set, ns.String(ERR_OUT_OF_MANA))
    addFixed(set, ns.String(ERR_GENERIC_NO_TARGET))
    fixed = set
    return set
end

-- The spell ids the action bars hold, from the actionbars section's record
-- (when it has one this session).
local function barSpells()
    local held = {}
    local bars = ns.state["actionbars"]
    if type(bars) == "table" and type(bars.slots) == "table" then
        for _, slot in ipairs(bars.slots) do
            if type(slot) == "table" and slot.type == "spell" and type(slot.id) == "number" then
                held[slot.id] = true
            end
        end
    end
    return held
end

-- Makes room in a full table: the spell counted longest ago goes, one the
-- bars do not hold first. A new spell the bars do not hold, with every row
-- held by the bars, is the one dropped. True when there is room now.
local function makeRoom(spell)
    local held = barSpells()
    local victim, at, heldVictim = nil, nil, nil
    for i, row in ipairs(store.spells) do
        local last = type(row.last) == "number" and row.last or 0
        local isHeld = held[row.id] == true
        local better = victim == nil
            or (heldVictim and not isHeld)
            or (heldVictim == isHeld and last < at)
        if better then
            victim, at, heldVictim = i, last, isHeld
        end
    end
    if victim == nil or (heldVictim and not held[spell]) then
        return false
    end
    byId[store.spells[victim].id] = nil
    table.remove(store.spells, victim)
    store.dropped = ns.Number(store.dropped + 1)
    return true
end

-- The row of a spell id, made when it has room.
local function rowOf(spell)
    local row = byId[spell]
    if row then
        return row
    end
    if #store.spells >= MAX_SPELLS and not makeRoom(spell) then
        store.dropped = ns.Number(store.dropped + 1)
        return nil
    end
    row = { id = ns.Number(spell), attempts = 0, successes = 0, refused = 0, interrupted = 0, reasons = {} }
    store.spells[#store.spells + 1] = row
    byId[spell] = row
    return row
end

local function tally(row, reason, kind, by)
    for _, entry in ipairs(row.reasons) do
        if entry.text == reason and entry.type == kind then
            entry.count = ns.Number(entry.count + by)
            return
        end
    end
    if #row.reasons < MAX_REASONS then
        row.reasons[#row.reasons + 1] = { text = ns.String(reason), type = ns.Number(kind), count = ns.Number(by) }
    elseif by > 0 then
        row.other_reasons = ns.Number((row.other_reasons or 0) + by)
    end
end

-- Moves one refusal of `row` from one reason to another (a message that
-- came after its refusal).
local function retag(row, from, fromType, to, toType)
    for i, entry in ipairs(row.reasons) do
        if entry.text == from and entry.type == fromType then
            entry.count = ns.Number(entry.count - 1)
            if entry.count <= 0 then
                table.remove(row.reasons, i)
            end
            tally(row, to, toType, 1)
            return
        end
    end
end

local function forget(list, guid)
    for i, entry in ipairs(list) do
        if entry.guid == guid then
            table.remove(list, i)
            return entry
        end
    end
    return nil
end

local function finished(guid)
    for _, entry in ipairs(done) do
        if entry.guid == guid then
            return true
        end
    end
    return false
end

local function remember(guid)
    done[#done + 1] = { guid = ns.String(guid) }
    while #done > MAX_DONE do
        table.remove(done, 1)
    end
end

-- One sent cast ended. `outcome`: "success", "refused" or "interrupted".
-- `loud`: a refusal that may take the message the client showed.
local function settle(spell, outcome, loud, now)
    local row = rowOf(spell)
    if not row then
        return
    end
    row.attempts = ns.Number(row.attempts + 1)
    row.last = ns.Number(now)
    if outcome == "success" then
        row.successes = ns.Number(row.successes + 1)
        return
    end
    if outcome == "interrupted" then
        row.interrupted = ns.Number(row.interrupted + 1)
        return
    end
    row.refused = ns.Number(row.refused + 1)
    local why, kind = NO_REASON, 0
    if loud and lastMessage and now - lastMessage.at <= REASON_WINDOW then
        why, kind = lastMessage.text, lastMessage.type
        lastMessage = nil
    end
    tally(row, why, kind, 1)
    if loud and why == NO_REASON then
        lastRefusal = { row = row, at = ns.Number(now) }
    else
        lastRefusal = nil
    end
end

-- One queued event, as the handler (outside every section) leaves it:
-- { kind, at, text, number }; kind 0 is an event whose payload was secret
-- or could not be tested. The handler reads only the event's own payload,
-- tests each value it uses with issecretvalue first, copies what it keeps
-- as a plain string or number, and keeps no game state; it runs in combat
-- too. The gather (section code) turns the queue into counts. At most
-- MAX_QUEUE events wait; any more are counted in `missed` and dropped.
local queued = {}
local missed = 0
local KIND_SENT, KIND_SUCCEEDED, KIND_FAILED, KIND_QUIET, KIND_INTERRUPTED, KIND_MESSAGE = 1, 2, 3, 4, 5, 6

-- UNIT_SPELLCAST_SENT's payload is the unit, the target (never read), the
-- cast GUID and the spell id; the others' the unit (never read: the frame
-- takes "player" only), the cast GUID and the spell id; UI_ERROR_MESSAGE's
-- the error type (a number) and the message.
local function queue(event, unit, a, b, c)
    if ns.state[INTENT] ~= store then
        return
    end
    local kind, first, second = 0, nil, nil
    if event == "UNIT_SPELLCAST_SENT" then
        kind, first, second = KIND_SENT, b, c
    elseif event == "UNIT_SPELLCAST_SUCCEEDED" then
        kind, first, second = KIND_SUCCEEDED, a, b
    elseif event == "UNIT_SPELLCAST_FAILED" then
        kind, first, second = KIND_FAILED, a, b
    elseif event == "UNIT_SPELLCAST_FAILED_QUIET" then
        kind, first, second = KIND_QUIET, a, b
    elseif event == "UNIT_SPELLCAST_INTERRUPTED" then
        kind, first, second = KIND_INTERRUPTED, a, b
    elseif event == "UI_ERROR_MESSAGE" then
        kind, first, second = KIND_MESSAGE, a, unit
    else
        return
    end
    if #queued >= MAX_QUEUE then
        missed = missed + 1
        return
    end
    local hidden = false
    if type(issecretvalue) == "function" then
        local okFirst, hiddenFirst = pcall(issecretvalue, first)
        local okSecond, hiddenSecond = pcall(issecretvalue, second)
        hidden = not okFirst or hiddenFirst ~= false or not okSecond or hiddenSecond ~= false
    end
    local text, number = nil, nil
    if hidden then
        kind = 0
    else
        if type(first) == "string" then
            local ok, cut = pcall(string.sub, first, 1, MAX_TEXT + 1)
            if ok and type(cut) == "string" then
                text = cut
            end
        end
        if type(second) == "number" then
            number = math.floor(second)
        end
    end
    queued[#queued + 1] = { kind, ns.Number(time()), ns.String(text), ns.Number(number) }
end

-- Section code: one queued event counted. What came through the queue is
-- copied into locals of its own (math.floor, string.sub) before anything
-- else uses it, so no value the client passed reaches ns.Number or ns.String.
local function apply(entry)
    local kind = entry[1]
    if type(kind) ~= "number" or type(entry[2]) ~= "number" then
        return
    end
    local now = math.floor(entry[2])
    if kind == 0 then
        store.secret = ns.Number(store.secret + 1)
        return
    end
    local text = nil
    if type(entry[3]) == "string" then
        text = string.sub(entry[3], 1, MAX_TEXT + 1)
    end
    local number = nil
    if type(entry[4]) == "number" then
        number = math.floor(entry[4])
    end
    if kind == KIND_MESSAGE then
        if type(text) ~= "string" or #text > MAX_TEXT then
            return
        end
        -- Kept only when it is one of the client's fixed strings.
        local shown = OTHER_REASON
        if fixedTexts()[text] then
            shown = cutReason(text) or OTHER_REASON
        end
        local code = 0
        if number and number >= 0 and number <= MAX_COUNT then
            code = number
        end
        if lastRefusal and now - lastRefusal.at <= REASON_WINDOW then
            retag(lastRefusal.row, NO_REASON, 0, shown, code)
            lastRefusal = nil
            lastMessage = nil
        else
            lastMessage = { text = shown, type = code, at = now }
        end
        return
    end
    if type(text) ~= "string" or #text > MAX_GUID or type(number) ~= "number" then
        return
    end
    local spell = number
    if spell < 1 or spell > 2147483647 then
        return
    end
    if kind == KIND_SENT then
        while #pending > 0 and (#pending >= MAX_PENDING or now - pending[1].at > PENDING_SECONDS) do
            table.remove(pending, 1)
        end
        forget(pending, text)
        pending[#pending + 1] = { guid = text, spell = spell, at = now }
        return
    end
    if finished(text) then
        return
    end
    -- An outcome with no earlier SENT is not an attempt this addon counts.
    local sent = forget(pending, text)
    if not sent then
        return
    end
    remember(text)
    if kind == KIND_SUCCEEDED then
        settle(spell, "success", false, now)
    elseif kind == KIND_INTERRUPTED then
        settle(spell, "interrupted", false, now)
    else
        settle(spell, "refused", kind == KIND_FAILED, now)
    end
end

-- Section code: the queue into the counts.
local function drain()
    local waiting = queued
    queued = {}
    if missed > 0 then
        store.missed = ns.Number((type(store.missed) == "number" and store.missed or 0) + missed)
        missed = 0
    end
    for _, entry in ipairs(waiting) do
        pcall(apply, entry)
    end
end

-- Asks for the next drain, out of combat only (Core.lua's wake); once a timer
-- is out another is not asked for until its time has passed.
local function arm()
    if not store.on then
        return
    end
    local now = ns.Number(time())
    if armedAt and now and now < armedAt + DRAIN_SECONDS then
        return
    end
    if ns.Wake(INTENT, DRAIN_SECONDS, DRAIN_EVENT) then
        armedAt = now
    end
end

local EVENTS = {
    "UNIT_SPELLCAST_SENT",
    "UNIT_SPELLCAST_SUCCEEDED",
    "UNIT_SPELLCAST_FAILED",
    "UNIT_SPELLCAST_FAILED_QUIET",
    "UNIT_SPELLCAST_INTERRUPTED",
}

local function stop()
    if watcher then
        pcall(watcher.UnregisterAllEvents, watcher)
        pcall(watcher.SetScript, watcher, "OnEvent", nil)
    end
    queued = {}
end

-- Makes the frame (once) and registers its events. False when the client
-- cannot (no CreateFrame or RegisterUnitEvent).
local function start()
    if type(CreateFrame) ~= "function" then
        return false
    end
    if not watcher then
        local ok, made = pcall(CreateFrame, "Frame")
        if not ok or type(made) ~= "table" then
            return false
        end
        watcher = made
    end
    if type(watcher.RegisterUnitEvent) ~= "function" or type(watcher.RegisterEvent) ~= "function" then
        return false
    end
    watcher:SetScript("OnEvent", function(_, event, ...)
        pcall(queue, event, ...)
    end)
    for _, event in ipairs(EVENTS) do
        pcall(watcher.RegisterUnitEvent, watcher, event, "player")
    end
    pcall(watcher.RegisterEvent, watcher, "UI_ERROR_MESSAGE")
    return true
end

-- The saved table, rebuilt from checked values and the bounds. A reason
-- that fails a check is left out; the rest of the record stays.
local function carried(saved)
    local r = type(saved) == "table" and saved.intent or nil
    if type(r) ~= "table" or type(r.absent) ~= "nil" then
        return
    end
    if r.on == true then
        store.on = true
    end
    if type(r.since) == "number" and r.since >= 0 then
        store.since = r.since
    end
    if type(r.secret) == "number" and r.secret >= 0 and r.secret <= MAX_COUNT then
        store.secret = r.secret
    end
    if type(r.dropped) == "number" and r.dropped >= 0 and r.dropped <= MAX_COUNT then
        store.dropped = r.dropped
    end
    if type(r.missed) == "number" and r.missed >= 0 and r.missed <= MAX_COUNT then
        store.missed = r.missed
    end
    if type(r.spells) ~= "table" then
        return
    end
    for _, saved_row in ipairs(r.spells) do
        if #store.spells >= MAX_SPELLS then
            break
        end
        local id = type(saved_row) == "table" and count(saved_row.id) or nil
        local attempts = type(saved_row) == "table" and count(saved_row.attempts) or nil
        local successes = type(saved_row) == "table" and count(saved_row.successes) or nil
        local refused = type(saved_row) == "table" and count(saved_row.refused) or nil
        local interrupted = type(saved_row) == "table" and count(saved_row.interrupted) or nil
        if id and id >= 1 and attempts and successes and refused and interrupted and not byId[id] then
            local row = {
                id = id,
                attempts = attempts,
                successes = successes,
                refused = refused,
                interrupted = interrupted,
                reasons = {},
            }
            if type(saved_row.last) == "number" and saved_row.last >= 0 then
                row.last = saved_row.last
            end
            if type(saved_row.other_reasons) == "number" and saved_row.other_reasons > 0 then
                if saved_row.other_reasons <= MAX_COUNT then
                    row.other_reasons = saved_row.other_reasons
                end
            end
            if type(saved_row.reasons) == "table" then
                for _, entry in ipairs(saved_row.reasons) do
                    local text = type(entry) == "table" and cutSavedReason(entry.text) or nil
                    local n = type(entry) == "table" and count(entry.count) or nil
                    local kind = type(entry) == "table" and count(entry.type) or nil
                    if text and n and n > 0 and #row.reasons < MAX_REASONS then
                        row.reasons[#row.reasons + 1] = { text = text, type = kind or 0, count = n }
                    end
                end
            end
            store.spells[#store.spells + 1] = row
            byId[id] = row
        end
    end
end

ns.Section({
    key = INTENT,
    path = { INTENT },
    not_gathered = "the intent log was not loaded this session",
    -- The queue is read when the world is entered, at the end of each fight,
    -- on a timer out of combat, and at logout (after Core.lua's own logout
    -- write, into the same table). These are events Core.lua listens for
    -- anyway; the gather returns at once while the switch is off.
    events = { "PLAYER_ENTERING_WORLD", "PLAYER_REGEN_ENABLED", "PLAYER_LOGOUT" },
    immediate = true,
    gather = function(event)
        if store.on then
            drain()
            if event == DRAIN_EVENT then
                armedAt = nil
            end
            arm()
        end
        return store
    end,
    -- At ADDON_LOADED: the switch and the counts the last session saved,
    -- rebuilt from checked values; the frame is made only when the switch
    -- was on. The live table is returned even when nothing was saved, so
    -- the file always says the switch's state. `dormant` is set when the
    -- client could not be asked (it is not the switch being off).
    carry = function(saved)
        carried(saved)
        if store.on and not start() then
            store.dormant = "the client has no CreateFrame or RegisterUnitEvent"
        end
        return store
    end,
})

-- `/wowlab intent [on|off|clear]`. The typed word is only compared. True
-- when it turned the switch on, so Core.lua asks for the first drain.
function ns.IntentCommand(word)
    if ns.state[INTENT] ~= store then
        ns.Say("the intent log is switched off with /wowlab skip; /wowlab unskip intent  turns it back on.")
        return false
    end
    if word == "on" then
        if not start() then
            store.dormant = "the client has no CreateFrame or RegisterUnitEvent"
            ns.Say("intent log: this client cannot be asked for cast events; nothing is kept.")
            return false
        end
        store.on = true
        store.dormant = nil
        store.since = store.since or ns.Number(time())
        ns.Say(
            "intent log: on. It counts, per spell, the attempts the game reports and how they end "
                .. "(counts only, no list of attempts); a spell is not told from a macro or a button."
        )
        return true
    elseif word == "off" then
        store.on = false
        stop()
        ns.Say("intent log: off; the counts so far are kept (/wowlab intent clear  drops them).")
    elseif word == "clear" then
        store.spells = {}
        store.secret = 0
        store.dropped = 0
        store.missed = nil
        store.since = store.on and ns.Number(time()) or nil
        byId = {}
        pending = {}
        done = {}
        queued = {}
        missed = 0
        lastMessage = nil
        lastRefusal = nil
        ns.Say("intent log: cleared; /reload or log out to save that.")
    elseif word == "" then
        local attempts = 0
        for _, row in ipairs(store.spells) do
            attempts = attempts + row.attempts
        end
        local state = store.on and "on" or "off"
        if store.dormant then
            state = "could not be turned on: " .. store.dormant
        end
        ns.Say("intent log: " .. state .. ", " .. #store.spells .. " spells, " .. attempts .. " attempts counted.")
    else
        ns.Say("/wowlab intent on  or  /wowlab intent off  or  /wowlab intent clear")
    end
    return false
end
