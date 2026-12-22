-- Intent (ADR-0047, M25-34): how often a spell the player presses ends in a
-- cast. Its own switch, `/wowlab intent on` (off by default; remembered).
--
-- While the switch is off nothing is registered: no frame, no event, no hook.
-- Turned on, it makes one frame of its own and registers on it
-- UNIT_SPELLCAST_SENT, _SUCCEEDED, _FAILED, _FAILED_QUIET and _INTERRUPTED
-- for the unit "player" only (RegisterUnitEvent), and UI_ERROR_MESSAGE. Turned
-- off, the frame's events are all unregistered. It hooks nothing and replaces
-- nothing (no hooksecurefunc, no secure frame is touched), so it cannot taint
-- a button, a macro or a bar.
--
-- What it counts (docs/LAB_PLAN.md section 13.1 holds the same definitions):
--   * by spell id, never by key, macro or action slot. The client names the
--     spell in each cast event and says nothing of which button or macro was
--     pressed, and the only way to learn that is a hook on a secure function,
--     which this addon does not make. The Lab joins a spell to the keys whose
--     action slot holds it; a macro's casts are counted under each spell it
--     casts, and a cast from a macro, an addon, a proc or the client itself
--     is counted like a key press [verify: no event tells them apart];
--   * a PRESS is one cast attempt that reaches an outcome: a success or a
--     failure. A cast the client queues is counted when it ends; one cast
--     attempt is one cast GUID, so a repeated event for it adds nothing;
--   * a SUCCESS is UNIT_SPELLCAST_SUCCEEDED for a cast GUID this session saw
--     sent (UNIT_SPELLCAST_SENT). One with no earlier SENT (an automatic or
--     instant cast the client made itself) is not a press and is not counted;
--   * a FAILURE is UNIT_SPELLCAST_FAILED or _FAILED_QUIET (also when no SENT
--     came before it: the client refused the press itself, as it does out
--     of range, for a spell not ready or in the global cooldown, or without
--     a resource [verify: whether FAILED fires for each]), or
--     UNIT_SPELLCAST_INTERRUPTED (a cast broken by an enemy, by moving, or
--     cancelled by the player; the client's event does not say which
--     [verify]);
--   * spam during the global cooldown: a press the client refuses is a
--     failure with the client's own reason ("not ready" in the client's
--     language), and so is counted; one it queues is one press when it
--     ends. A wowlab reader therefore shows the reason beside the rate;
--   * a macro with several casts: each cast is one press of its own spell;
--   * the REASON of a failure is the text of UI_ERROR_MESSAGE the client
--     showed within one second before it, or after it [verify: which comes
--     first]; else "no reason given"; an interruption is "interrupted or
--     cancelled". Kept as the client wrote it, in its language, at most
--     MAX_REASON bytes, at most MAX_REASONS distinct per spell (the rest
--     counted in `other_reasons`).
--
-- Saved as counts only: per spell, presses, successes, failures, the reasons
-- with counts. Never a time per press, never a target, never a list of
-- presses. Kept across sessions until `/wowlab intent clear`; the table the
-- file held is rebuilt once at ADDON_LOADED and is the one table written
-- back, so a kept count is never added into a new one twice (M25-72: this
-- section has a carry, so Core.lua's kept-record path leaves it alone, and a
-- short session writes back what it loaded).
--
-- Secret values (ADR-0026): the handler reads only the event's own payload,
-- never game state, so it is safe in combat; every payload value it uses is
-- tested with issecretvalue first, and an event with a secret value in it is
-- dropped and counted in `secret`. The target of a cast is never read.

local _, ns = ...

local INTENT = "intent"

-- Bounds.
local MAX_SPELLS = 200
local MAX_REASONS = 6
local MAX_REASON = 64
local MAX_PENDING = 32
local MAX_DONE = 16
local MAX_GUID = 128
local MAX_COUNT = 1000000000
-- Seconds a cast may stay sent without an outcome, and a message may belong
-- to a failure.
local PENDING_SECONDS = 30
local REASON_WINDOW = 1

local NO_REASON = "no reason given"
local INTERRUPTED = "interrupted or cancelled"

-- The live record, written back whole.
local store = { on = false, spells = {}, secret = 0, dropped = 0 }
-- Each spell's row by id; never saved.
local byId = {}
-- Casts sent and not yet over { guid, spell, at }; casts just over { guid }.
local pending = {}
local done = {}
-- The last UI_ERROR_MESSAGE { text, at }, and the last failure { row, at }.
local lastMessage = nil
local lastFailure = nil
-- The frame, made on the first `on`.
local watcher = nil

-- `text` cut to at most MAX_REASON bytes on a character boundary; nil when
-- it holds a control byte or is empty.
local function cutReason(text)
    if type(text) ~= "string" or text == "" or string.find(text, "%c") then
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
    if type(text) ~= "string" or text == "" or string.find(text, "%c") then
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

-- The row of a spell id, made when it has room.
local function rowOf(spell)
    local row = byId[spell]
    if row then
        return row
    end
    if #store.spells >= MAX_SPELLS then
        store.dropped = ns.Number(store.dropped + 1)
        return nil
    end
    row = { id = ns.Number(spell), presses = 0, successes = 0, failures = 0, reasons = {} }
    store.spells[#store.spells + 1] = row
    byId[spell] = row
    return row
end

local function tally(row, reason, by)
    for _, entry in ipairs(row.reasons) do
        if entry.text == reason then
            entry.count = ns.Number(entry.count + by)
            return
        end
    end
    if #row.reasons < MAX_REASONS then
        row.reasons[#row.reasons + 1] = { text = ns.String(reason), count = ns.Number(by) }
    elseif by > 0 then
        row.other_reasons = ns.Number((row.other_reasons or 0) + by)
    end
end

-- Moves one failure of `row` from one reason to another (a message that
-- came after its failure).
local function retag(row, from, to)
    for i, entry in ipairs(row.reasons) do
        if entry.text == from then
            entry.count = ns.Number(entry.count - 1)
            if entry.count <= 0 then
                table.remove(row.reasons, i)
            end
            tally(row, to, 1)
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

-- One cast ended: success, or failure with `reason` (nil: the last message).
local function settle(spell, ok, reason, now)
    local row = rowOf(spell)
    if not row then
        return
    end
    row.presses = ns.Number(row.presses + 1)
    if ok then
        row.successes = ns.Number(row.successes + 1)
        return
    end
    row.failures = ns.Number(row.failures + 1)
    local why = reason
    if why == nil then
        if lastMessage and now - lastMessage.at <= REASON_WINDOW then
            why = lastMessage.text
            lastMessage = nil
        else
            why = NO_REASON
        end
    end
    tally(row, why, 1)
    lastFailure = { row = row, at = ns.Number(now), reason = ns.String(why) }
end

-- One queued event, as the handler (outside every section) leaves it:
-- { kind, at, text, spell }; kind 0 is an event whose payload was
-- secret or could not be tested. The handler reads only the event's own
-- payload, tests each value it uses with issecretvalue first, copies what it
-- keeps as a plain string or number, and keeps no game state; it runs in
-- combat too. The gather (section code) turns the queue into counts. At most
-- MAX_QUEUE events wait; any more are counted in `missed` and dropped.
local MAX_QUEUE = 1000
local queued = {}
local missed = 0
local KIND_SENT, KIND_SUCCEEDED, KIND_FAILED, KIND_INTERRUPTED, KIND_MESSAGE = 1, 2, 3, 4, 5

-- UNIT_SPELLCAST_SENT's payload is the unit, the target (never read), the
-- cast GUID and the spell id; the others' the unit (never read: the frame
-- takes "player" only), the cast GUID and the spell id; UI_ERROR_MESSAGE's
-- the error type (never read) and the message.
local function queue(event, _, a, b, c)
    if ns.state[INTENT] ~= store then
        return
    end
    local kind, first, second = 0, nil, nil
    if event == "UNIT_SPELLCAST_SENT" then
        kind, first, second = KIND_SENT, b, c
    elseif event == "UNIT_SPELLCAST_SUCCEEDED" then
        kind, first, second = KIND_SUCCEEDED, a, b
    elseif event == "UNIT_SPELLCAST_FAILED" or event == "UNIT_SPELLCAST_FAILED_QUIET" then
        kind, first, second = KIND_FAILED, a, b
    elseif event == "UNIT_SPELLCAST_INTERRUPTED" then
        kind, first, second = KIND_INTERRUPTED, a, b
    elseif event == "UI_ERROR_MESSAGE" then
        kind, first = KIND_MESSAGE, a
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
            local ok, cut = pcall(string.sub, first, 1, MAX_GUID + 1)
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
        text = string.sub(entry[3], 1, MAX_GUID + 1)
    end
    if kind == KIND_MESSAGE then
        local reason = cutReason(text)
        if not reason then
            return
        end
        if lastFailure and lastFailure.reason == NO_REASON and now - lastFailure.at <= REASON_WINDOW then
            retag(lastFailure.row, NO_REASON, reason)
            lastFailure = nil
        else
            lastMessage = { text = reason, at = now }
        end
        return
    end
    if type(text) ~= "string" or #text > MAX_GUID or type(entry[4]) ~= "number" then
        return
    end
    local spell = math.floor(entry[4])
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
    local sent = forget(pending, text)
    if kind == KIND_SUCCEEDED then
        if sent then
            remember(text)
            settle(spell, true, nil, now)
        end
    elseif kind == KIND_INTERRUPTED then
        remember(text)
        settle(spell, false, INTERRUPTED, now)
    else
        remember(text)
        settle(spell, false, nil, now)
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

-- The saved table, rebuilt from checked values and the bounds.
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
    if type(r.spells) ~= "table" then
        return
    end
    for _, saved_row in ipairs(r.spells) do
        if #store.spells >= MAX_SPELLS then
            break
        end
        local id = type(saved_row) == "table" and count(saved_row.id) or nil
        local presses = type(saved_row) == "table" and count(saved_row.presses) or nil
        local successes = type(saved_row) == "table" and count(saved_row.successes) or nil
        local failures = type(saved_row) == "table" and count(saved_row.failures) or nil
        if id and id >= 1 and presses and successes and failures and not byId[id] then
            local row = {
                id = id,
                presses = presses,
                successes = successes,
                failures = failures,
                reasons = {},
            }
            if type(saved_row.other_reasons) == "number" and saved_row.other_reasons > 0 then
                if saved_row.other_reasons <= MAX_COUNT then
                    row.other_reasons = saved_row.other_reasons
                end
            end
            if type(saved_row.reasons) == "table" then
                for _, entry in ipairs(saved_row.reasons) do
                    local text = type(entry) == "table" and cutSavedReason(entry.text) or nil
                    local n = type(entry) == "table" and count(entry.count) or nil
                    if text and n and n > 0 and #row.reasons < MAX_REASONS then
                        row.reasons[#row.reasons + 1] = { text = text, count = n }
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
    -- The queue is read at the end of each fight and at logout (after Core.lua's
    -- own logout write, into the same table). These are events Core.lua
    -- listens for anyway; the gather returns at once while the switch is off.
    events = { "PLAYER_REGEN_ENABLED", "PLAYER_LOGOUT" },
    immediate = true,
    gather = function()
        if store.on then
            drain()
        end
        return store
    end,
    -- At ADDON_LOADED: the switch and the counts the last session saved,
    -- rebuilt from checked values; the frame is made only when the switch
    -- was on. The live table is returned even when nothing was saved, so
    -- the file always says the switch's state.
    carry = function(saved)
        carried(saved)
        if store.on and not start() then
            store.on = false
            store.dormant = "the client has no CreateFrame or RegisterUnitEvent"
        end
        return store
    end,
})

-- `/wowlab intent [on|off|clear]`. The typed word is only compared.
function ns.IntentCommand(word)
    if ns.state[INTENT] ~= store then
        ns.Say("the intent log is switched off with /wowlab skip; /wowlab unskip intent  turns it back on.")
        return
    end
    if word == "on" then
        if not start() then
            store.dormant = "the client has no CreateFrame or RegisterUnitEvent"
            ns.Say("intent log: this client cannot be asked for cast events; nothing is kept.")
            return
        end
        store.on = true
        store.dormant = nil
        store.since = store.since or ns.Number(time())
        ns.Say(
            "intent log: on. It counts, per spell, the presses that end in a cast and the ones that fail "
                .. "and why (counts only, no list of presses); a spell is not told from a macro or a button."
        )
    elseif word == "off" then
        store.on = false
        stop()
        ns.Say("intent log: off; the counts so far are kept (/wowlab intent clear  drops them).")
    elseif word == "clear" then
        store.spells = {}
        store.secret = 0
        store.dropped = 0
        store.since = store.on and ns.Number(time()) or nil
        byId = {}
        pending = {}
        done = {}
        lastMessage = nil
        lastFailure = nil
        ns.Say("intent log: cleared; /reload or log out to save that.")
    elseif word == "" then
        local presses = 0
        for _, row in ipairs(store.spells) do
            presses = presses + row.presses
        end
        ns.Say(
            "intent log: " .. (store.on and "on" or "off") .. ", " .. #store.spells .. " spells, " .. presses
                .. " presses counted."
        )
    else
        ns.Say("/wowlab intent on  or  /wowlab intent off  or  /wowlab intent clear")
    end
end
