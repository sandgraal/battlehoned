-- Addon errors and resource use (ADR-0047, M25-23): two sections, each its
-- own switch.
--
-- `errors` (on by default; `/battlehoned errors off` pauses it, `/battlehoned skip
-- errors` drops it): every Lua error the client's error handler sees, kept as
-- its message, its stack, the addon folder the message (or else the stack)
-- names, a count, and the time() it was first and last seen. The handler is
-- set at Battlehoned's own ADDON_LOADED (from the section's carry, unless the
-- saved record is paused), so errors raised while addons that load after
-- Battlehoned are loading are seen; those raised while addons that load before it
-- are loading are not. It is chained: the handler it replaced (the default
-- UI's, or another addon's) is always called after it with the same
-- arguments, and what battlehoned does with an error runs through pcall, so a
-- failure in it never hides the original error. An addon that keeps the
-- handler to itself (BugGrabber, BugSack's half, is believed to replace
-- seterrorhandler [verify]) leaves `handler = "refused"`: Battlehoned then says in
-- chat that it records no errors this session and that addon still shows
-- them. One that sets its own later leaves "replaced" at the next gather.
-- Bounded so the file cannot balloon: one entry per distinct message and
-- stack (a repeat only counts), at most MAX_ERRORS entries (the one seen
-- longest ago is dropped first, counted in `dropped`), a message cut at
-- MAX_MESSAGE bytes, a stack at MAX_STACK and an addon folder name at
-- MAX_ADDON_NAME, each on a UTF-8 character boundary. Kept across sessions
-- until `/battlehoned errors clear`. An error is queued in combat too: the handler
-- reads only the error itself, issecretvalue, debugstack and time(), and no
-- game state. An error value that is secret, or that cannot be tested, is
-- counted in `secret` and not kept; an empty one is kept as EMPTY_MESSAGE.
--
-- `resources` (off by default; `/battlehoned resources on`): per-addon memory
-- (GetAddOnMemoryUsage, KiB) and, only where the scriptProfile setting is
-- already "1", CPU (GetAddOnCPUUsage, milliseconds since the UI loaded),
-- sampled at most once every SAMPLE_SECONDS seconds, out of combat only, for
-- loaded addons. The addon never turns scriptProfile on, and reads it once a
-- session, at the first sample (a change takes a /reload). Its cost, said in
-- chat: scriptProfile costs frame rate while it is on, and each memory
-- sample may cause a brief stutter [verify]. History: the last
-- MAX_SAMPLES samples of this session (`sampled_at`), each addon's values
-- aligned to the end of that list (an addon loaded later has a shorter
-- list), at most MAX_ADDONS addons. A session's first sample replaces what
-- the last session kept.
--
-- What stays out: no chat, no other player's data, nothing sent. The record
-- is in BattlehonedCharDB, read by the Lab as data (L3).

local _, ns = ...

local ERRORS = "errors"
local RESOURCES = "resources"

-- Errors' bounds (ADR-0047: 200 distinct errors, 4 KiB per stack).
local MAX_ERRORS = 200
local MAX_STACK = 4096
local MAX_MESSAGE = 2048
local MAX_ADDON_NAME = 64
-- What `keep` stores for an error whose message is the empty string.
local EMPTY_MESSAGE = "(empty message)"

-- Resources' bounds (ADR-0047: at most once a minute, at most 60 samples).
local SAMPLE_SECONDS = 60
local MAX_SAMPLES = 60
local MAX_ADDONS = 200
local SAMPLE_EVENT = "BATTLEHONED_RESOURCES_SAMPLE"

-- Errors -----------------------------------------------------------------------

-- The live record: Core.lua's ns.state.errors is this table from the first
-- gather on, and ns.Write puts this same table into BattlehonedCharDB, so what the
-- PLAYER_LOGOUT gather (after Core.lua's write) adds is saved too.
local store = { handler = "not set", seen = 0, dropped = 0, list = {} }
-- Each entry by its message, then by its stack ("" for none); never saved.
local byMessage = {}
-- The handler this one replaced, called after it with the same arguments.
local previous = nil
-- battlehoned's handler as the client gave it back, to tell whether it is still set.
local mine = nil
local installed = false
-- What the handler caught since the last gather, each { message, stack,
-- first seen, count, last seen } (the last only once it repeats): a repeat
-- of the entry before is only counted. At most MAX_PENDING entries; any more
-- are counted in `missed` and not kept.
local MAX_PENDING = 100
local pending = {}
local missed = 0
-- What `queue` queues in place of an error that is secret or untestable:
-- compared by identity only, never stored, and counted as `secret`.
local SECRET = {}

-- `text` cut to at most `limit` bytes on a UTF-8 character boundary: a
-- lead byte whose sequence the cut would split is left out with it.
-- For what the session sees (keep, folderIn, the sampler).
local function cutText(text, limit)
    local n = #text
    if n > limit then
        n = limit
        local i = limit
        while i > 0 and i > limit - 4 do
            local b = string.byte(text, i)
            if b < 128 then
                break
            end
            if b >= 192 then
                local need = b >= 240 and 4 or (b >= 224 and 3 or 2)
                if limit - i + 1 < need then
                    n = i - 1
                end
                break
            end
            i = i - 1
        end
    end
    return string.sub(text, 1, n)
end

-- An addon folder name as kept: printable only (no control byte, no C1
-- control as UTF-8, no slash or colon), cut on a character boundary; nil
-- when it is anything else or empty.
-- For what the session sees (keep, folderIn, the sampler).
local function folderName(name)
    if type(name) ~= "string" or name == "" then
        return nil
    end
    if string.find(name, "[%c/\\:]") or string.find(name, "\194[\128-\159]") then
        return nil
    end
    return cutText(name, MAX_ADDON_NAME)
end

-- `text` cut to at most `limit` bytes on a UTF-8 character boundary: a
-- lead byte whose sequence the cut would split is left out with it.
-- The same for what the saved file holds (the carries); a copy, so a value
-- the client passed never reaches the carries' code.
local function cutSaved(text, limit)
    local n = #text
    if n > limit then
        n = limit
        local i = limit
        while i > 0 and i > limit - 4 do
            local b = string.byte(text, i)
            if b < 128 then
                break
            end
            if b >= 192 then
                local need = b >= 240 and 4 or (b >= 224 and 3 or 2)
                if limit - i + 1 < need then
                    n = i - 1
                end
                break
            end
            i = i - 1
        end
    end
    return string.sub(text, 1, n)
end

-- An addon folder name as kept: printable only (no control byte, no C1
-- control as UTF-8, no slash or colon), cut on a character boundary; nil
-- when it is anything else or empty.
-- The same for what the saved file holds (the carries); a copy, so a value
-- the client passed never reaches the carries' code.
local function savedFolderName(name)
    if type(name) ~= "string" or name == "" then
        return nil
    end
    if string.find(name, "[%c/\\:]") or string.find(name, "\194[\128-\159]") then
        return nil
    end
    return cutSaved(name, MAX_ADDON_NAME)
end

local function secret(value)
    if type(issecretvalue) ~= "function" then
        return false
    end
    local ok, hidden = pcall(issecretvalue, value)
    return not ok or hidden ~= false
end

-- The addon folder a message or stack names: the first
-- `AddOns/<folder>/` (either slash, any case of AddOns), or nil.
local function folderIn(text)
    if type(text) ~= "string" then
        return nil
    end
    local folder = string.match(text, "[Aa][Dd][Dd][Oo][Nn][Ss][/\\]([^/\\:%s]+)[/\\]")
    return folderName(folder)
end

local function remember(entry)
    local stacks = byMessage[entry.message]
    if type(stacks) ~= "table" then
        stacks = {}
        byMessage[entry.message] = stacks
    end
    stacks[entry.stack or ""] = entry
end

-- Drops the entry seen longest ago, to make room for a new one.
local function dropOldest()
    local list = store.list
    local oldest, at = nil, nil
    for i, entry in ipairs(list) do
        local last = type(entry.last_seen) == "number" and entry.last_seen or 0
        if not oldest or last < at then
            oldest, at = i, last
        end
    end
    if oldest then
        local stacks = byMessage[list[oldest].message]
        if type(stacks) == "table" then
            stacks[list[oldest].stack or ""] = nil
        end
        table.remove(list, oldest)
        store.dropped = store.dropped + 1
    end
end

-- Keeps one queued error, `count` times, first and last seen at the times
-- the handler took.
local function keep(message, stack, first, last, count)
    if type(count) ~= "number" or type(first) ~= "number" or type(last) ~= "number" then
        return
    end
    store.seen = math.floor(store.seen + count)
    if message == SECRET or secret(message) or secret(stack) then
        store.secret = math.floor((type(store.secret) == "number" and store.secret or 0) + count)
        return
    end
    local text = "(an error value that is not text)"
    if message == "" then
        text = EMPTY_MESSAGE
    elseif type(message) == "string" then
        text = cutText(message, MAX_MESSAGE)
    end
    local trace = nil
    if type(stack) == "string" and stack ~= "" then
        trace = cutText(stack, MAX_STACK)
    end
    local clipped = (type(message) == "string" and #message > MAX_MESSAGE)
        or (type(stack) == "string" and #stack > MAX_STACK)
    local stacks = byMessage[text]
    local known = type(stacks) == "table" and stacks[trace or ""] or nil
    if known then
        known.count = math.floor(known.count + count)
        known.last_seen = math.floor(last)
        return
    end
    if #store.list >= MAX_ERRORS then
        dropOldest()
    end
    local entry = {
        message = text,
        stack = trace,
        addon = folderIn(text) or folderIn(trace),
        count = math.floor(count),
        first_seen = math.floor(first),
        last_seen = math.floor(last),
        clipped = clipped or nil,
    }
    store.list[#store.list + 1] = entry
    remember(entry)
end

-- Moves what the handler queued into the record. The first time a session
-- it indexes the kept entries first.
local indexed = false
local function drain()
    if not indexed then
        indexed = true
        for _, entry in ipairs(store.list) do
            remember(entry)
        end
    end
    local queued = pending
    pending = {}
    for _, item in ipairs(queued) do
        if type(item) == "table" then
            pcall(keep, item[1], item[2], item[3], item[5] or item[3], item[4])
        end
    end
    if missed > 0 then
        store.missed = (type(store.missed) == "number" and store.missed or 0) + missed
        store.seen = store.seen + missed
        missed = 0
    end
end

-- Queues one error for the gather, outside every section; the handler calls
-- it through pcall, so a failure here never hides the error. A secret or
-- untestable message or stack is tested before anything else touches it and
-- queued as SECRET. Otherwise what is queued is a cut copy of the message
-- and the stack, never the values the client passed (an error may be a
-- table); a repeat of the last queued error is only counted. Nothing is
-- queued once the section is switched off (Core.lua then forgets the record)
-- or paused.
local function queue(message, stack)
    if store.paused or ns.state[ERRORS] ~= store then
        return
    end
    local text, trace = nil, nil
    if type(issecretvalue) == "function" then
        local okMessage, hiddenMessage = pcall(issecretvalue, message)
        local okStack, hiddenStack = pcall(issecretvalue, stack)
        if not okMessage or hiddenMessage ~= false or not okStack or hiddenStack ~= false then
            text = SECRET
        end
    end
    if text == nil and type(message) == "string" then
        local ok, cut = pcall(string.sub, message, 1, MAX_MESSAGE + 1)
        if ok and type(cut) == "string" then
            text = cut
        end
    end
    if text ~= SECRET and type(stack) == "string" then
        local ok, cut = pcall(string.sub, stack, 1, MAX_STACK + 1)
        if ok and type(cut) == "string" then
            trace = cut
        end
    end
    local now = time()
    local last = pending[#pending]
    if last and last[1] == text and last[2] == trace then
        last[4] = last[4] + 1
        last[5] = now
    elseif #pending < MAX_PENDING then
        pending[#pending + 1] = { text, trace, now, 1 }
    else
        missed = missed + 1
    end
end

-- What Battlehoned says when another addon keeps the error handler to itself.
local REFUSED = "another addon (BugGrabber, if installed) keeps the error handler; Battlehoned records no "
    .. "errors this session; that addon still shows them."

-- Sets the handler once a session, chained to the one in place. The handler
-- is written here, where it is handed to the client. It runs outside every
-- section, so it does as little as it can: it takes the stack, queues the
-- error through pcall, and always hands it, unchanged, to the handler it
-- replaced. The queue is read by the section's gather. Called from the
-- section's carry, at Battlehoned's ADDON_LOADED, and from its gather, after
-- `/battlehoned errors on`.
local function install()
    if installed or store.paused then
        return
    end
    installed = true
    if type(geterrorhandler) ~= "function" or type(seterrorhandler) ~= "function" then
        store.handler = "missing"
        return
    end
    local ok, prior = pcall(geterrorhandler)
    if not ok or type(prior) ~= "function" then
        store.handler = "missing"
        return
    end
    previous = prior
    pcall(seterrorhandler, function(...)
        local stack = nil
        if type(debugstack) == "function" then
            local okStack, trace = pcall(debugstack, 2)
            if okStack then
                stack = trace
            end
        end
        pcall(queue, (...), stack)
        if previous then
            return previous(...)
        end
    end)
    local okNow, now = pcall(geterrorhandler)
    if okNow and type(now) == "function" and now ~= prior then
        mine = now
        store.handler = "chained"
    else
        store.handler = "refused"
        previous = nil
        ns.Say(REFUSED)
    end
end

-- Whether battlehoned's handler is still the one the client calls.
local function stillSet()
    if store.handler ~= "chained" then
        return
    end
    local ok, now = pcall(geterrorhandler)
    if ok and now ~= mine then
        store.handler = "replaced"
    end
end

-- One saved entry, rebuilt from checked values and the bounds, or nil: an
-- entry an older build saved with an empty message, a name with a control
-- byte, or a cut through a character is cleaned the same way `keep` would.
local function carried(entry)
    if type(entry) ~= "table" or type(entry.message) ~= "string" then
        return nil
    end
    local out = { count = 1 }
    local message = entry.message == "" and EMPTY_MESSAGE or cutSaved(entry.message, MAX_MESSAGE)
    if type(message) == "string" then
        out.message = message
    end
    if type(entry.stack) == "string" and entry.stack ~= "" then
        local stack = cutSaved(entry.stack, MAX_STACK)
        if type(stack) == "string" then
            out.stack = stack
        end
    end
    local addon = savedFolderName(entry.addon)
    if type(addon) == "string" then
        out.addon = addon
    end
    if type(entry.count) == "number" and entry.count >= 1 then
        out.count = entry.count
    end
    if type(entry.first_seen) == "number" then
        out.first_seen = entry.first_seen
    end
    if type(entry.last_seen) == "number" then
        out.last_seen = entry.last_seen
    end
    if entry.clipped == true then
        out.clipped = true
    end
    return out
end

ns.Section({
    key = ERRORS,
    path = { ERRORS },
    -- The handler is set by the carry, at Battlehoned's ADDON_LOADED; the queue is
    -- read at each loading screen, at the end of each fight, on the first
    -- pass, on `/battlehoned save`, and at logout (after Core.lua's own logout
    -- write, into the same table).
    events = { "PLAYER_ENTERING_WORLD", "PLAYER_REGEN_ENABLED", "PLAYER_LOGOUT" },
    immediate = true,
    on_world = true,
    not_gathered = "the error handler was not set this session",
    -- At ADDON_LOADED: what the last session kept, rebuilt from checked
    -- values and the bounds; then the handler is set, unless paused. The
    -- live record is returned even when nothing was saved, so the handler
    -- queues from here on.
    carry = function(saved)
        local r = type(saved) == "table" and saved.errors or nil
        if type(r) ~= "table" or type(r.absent) ~= "nil" then
            install()
            return store
        end
        if r.paused == true then
            store.paused = true
        end
        if type(r.seen) == "number" and r.seen >= 0 then
            store.seen = r.seen
        end
        if type(r.dropped) == "number" and r.dropped >= 0 then
            store.dropped = r.dropped
        end
        if type(r.missed) == "number" and r.missed >= 0 then
            store.missed = r.missed
        end
        if type(r.secret) == "number" and r.secret >= 0 then
            store.secret = r.secret
        end
        if type(r.list) == "table" then
            for _, entry in ipairs(r.list) do
                if #store.list >= MAX_ERRORS then
                    break
                end
                local kept = carried(entry)
                if kept then
                    store.list[#store.list + 1] = kept
                end
            end
        end
        install()
        return store
    end,
    gather = function()
        install()
        stillSet()
        drain()
        return store
    end,
})

-- The settings page's reading of the same switch (M30-19): "on", "off",
-- or "skipped" (switched off with `/battlehoned skip`). Literals only.
function ns.ErrorsState()
    if ns.state[ERRORS] ~= store then
        return "skipped"
    end
    if store.paused then
        return "off"
    end
    return "on"
end

-- `/battlehoned errors [on|off|clear]`. The typed word is only compared.
function ns.ErrorsCommand(word)
    if ns.state[ERRORS] ~= store then
        ns.Say("addon errors are switched off with /battlehoned skip; /battlehoned unskip errors  turns them back on.")
        return
    end
    if word == "off" then
        store.paused = true
        ns.Say("addon errors: off; nothing more is kept (/battlehoned errors on  turns them on).")
    elseif word == "on" then
        store.paused = nil
        ns.Say("addon errors: on (the handler is set at the next loading screen or fight's end if it was not).")
        if store.handler == "refused" then
            ns.Say(REFUSED)
        end
    elseif word == "clear" then
        -- At once, so an error queued after the clear survives the next drain.
        pending = {}
        missed = 0
        byMessage = {}
        store.list = {}
        store.seen = 0
        store.dropped = 0
        store.missed = nil
        store.secret = nil
        ns.Say("addon errors: cleared; /reload or log out to save that.")
    elseif word == "" then
        ns.Say(
            "addon errors: "
                .. (store.paused and "off" or "on")
                .. ", "
                .. #store.list
                .. " kept of "
                .. store.seen
                .. " seen (handler "
                .. store.handler
                .. ")."
        )
        if store.handler == "refused" then
            ns.Say(REFUSED)
        end
    else
        ns.Say("/battlehoned errors on  or  /battlehoned errors off  or  /battlehoned errors clear")
    end
end

-- Resources --------------------------------------------------------------------

-- The live record, as for errors. `on` is the switch, saved; off by default.
local usage = { on = false }
-- time() a sample timer was last asked for. A timer that ends in combat is
-- dropped (Core.lua's wake): once SAMPLE_SECONDS have passed since it was
-- asked for, the next end of combat or loading screen asks again; a timer
-- that ends before its time (an older one) is ignored.
local armedAt = nil
-- The session's first sample replaces what the last session kept.
local sampledThisSession = false

local function inCombatNow()
    if type(InCombatLockdown) ~= "function" then
        return false
    end
    local ok, locked = pcall(InCombatLockdown)
    return not ok or locked == true
end

local function arm()
    if not usage.on then
        return
    end
    local now = ns.Number(time())
    if armedAt and now and now < armedAt + SAMPLE_SECONDS then
        return
    end
    if ns.Wake(RESOURCES, SAMPLE_SECONDS, SAMPLE_EVENT) then
        armedAt = now
    end
end

-- "on" when scriptProfile is "1", "off" when "0", nil when not known.
local function profiling()
    local get = ns.Fn(C_CVar, "GetCVar")
    if not get then
        return nil
    end
    local value = ns.Call(get, "scriptProfile")
    if secret(value) then
        return nil
    end
    if value == "1" then
        return "on"
    elseif value == "0" then
        return "off"
    end
    return nil
end

local function whole(value)
    if type(value) ~= "number" or secret(value) or value ~= value or value < 0 then
        return 0
    end
    return ns.Number(math.floor(value + 0.5))
end

-- Drops the oldest values so at most MAX_SAMPLES are kept, each addon's list
-- no longer than the times.
local function trim()
    while #usage.sampled_at > MAX_SAMPLES do
        table.remove(usage.sampled_at, 1)
    end
    local most = #usage.sampled_at
    for _, row in ipairs(usage.addons) do
        while #row.kib > most do
            table.remove(row.kib, 1)
        end
        while type(row.cpu_ms) == "table" and #row.cpu_ms > most do
            table.remove(row.cpu_ms, 1)
        end
    end
end

local function sample()
    if inCombatNow() then
        return
    end
    local count = ns.Fn(C_AddOns, "GetNumAddOns")
    local info = ns.Fn(C_AddOns, "GetAddOnInfo")
    local isLoaded = ns.Fn(C_AddOns, "IsAddOnLoaded")
    if not count or not info or not isLoaded or type(GetAddOnMemoryUsage) ~= "function" then
        usage.dormant = "C_AddOns.GetNumAddOns, GetAddOnInfo, IsAddOnLoaded or GetAddOnMemoryUsage missing"
        return
    end
    local total = ns.Call(count)
    if type(total) ~= "number" or secret(total) then
        usage.dormant = "C_AddOns.GetNumAddOns gave no number"
        return
    end
    usage.dormant = nil
    if not sampledThisSession then
        sampledThisSession = true
        usage.sampled_at = {}
        usage.addons = {}
        usage.carried = nil
        usage.cpu_absent = nil
        usage.cpu = ns.String(profiling())
    end
    if type(UpdateAddOnMemoryUsage) == "function" then
        pcall(UpdateAddOnMemoryUsage)
    end
    if usage.cpu == "on" and type(GetAddOnCPUUsage) ~= "function" then
        usage.cpu_absent = "GetAddOnCPUUsage missing"
    end
    local cpu = usage.cpu == "on" and type(GetAddOnCPUUsage) == "function"
    if cpu and type(UpdateAddOnCPUUsage) == "function" then
        pcall(UpdateAddOnCPUUsage)
    end
    usage.sampled_at[#usage.sampled_at + 1] = ns.Number(time())
    -- By the name as kept (cut, cleaned), so a long name is one row.
    local rows = {}
    for _, row in ipairs(usage.addons) do
        rows[row.name] = row
    end
    for i = 1, math.min(total, MAX_ADDONS * 2) do
        local full = ns.Call(info, i)
        local name = not secret(full) and folderName(full) or nil
        if type(name) == "string" and ns.Call(isLoaded, i) == true then
            local row = rows[name]
            if not row and #usage.addons < MAX_ADDONS then
                row = { name = ns.String(name), kib = {} }
                if cpu then
                    row.cpu_ms = {}
                end
                usage.addons[#usage.addons + 1] = row
                rows[name] = row
            end
            if row then
                row.kib[#row.kib + 1] = whole(ns.Call(GetAddOnMemoryUsage, i))
                if cpu and type(row.cpu_ms) == "table" then
                    row.cpu_ms[#row.cpu_ms + 1] = whole(ns.Call(GetAddOnCPUUsage, i))
                end
            end
        end
    end
    trim()
end

ns.Section({
    key = RESOURCES,
    path = { RESOURCES },
    events = { "PLAYER_ENTERING_WORLD", "PLAYER_REGEN_ENABLED" },
    immediate = true,
    -- At ADDON_LOADED: the switch and the last session's samples, rebuilt
    -- from checked values; the first sample of this session replaces them.
    carry = function(saved)
        local r = type(saved) == "table" and saved.resources or nil
        if type(r) ~= "table" or r.on ~= true then
            return usage
        end
        usage.on = true
        usage.carried = true
        usage.cpu = r.cpu == "on" and "on" or (r.cpu == "off" and "off" or nil)
        usage.sampled_at = ns.Numbers(r.sampled_at)
        usage.addons = {}
        if type(r.addons) == "table" then
            for _, row in ipairs(r.addons) do
                if #usage.addons >= MAX_ADDONS then
                    break
                end
                local name = type(row) == "table" and savedFolderName(row.name) or nil
                if type(name) == "string" then
                    local out = {
                        name = ns.String(name),
                        kib = ns.Numbers(row.kib),
                    }
                    if type(row.cpu_ms) == "table" then
                        out.cpu_ms = ns.Numbers(row.cpu_ms)
                    end
                    usage.addons[#usage.addons + 1] = out
                end
            end
        end
        trim()
        return usage
    end,
    -- On entering the world and at the end of combat: ask for the next
    -- sample; on the sample timer (out of combat, Core.lua's wake): sample.
    gather = function(event)
        if not usage.on then
            return usage
        end
        if event == SAMPLE_EVENT then
            local now = ns.Number(time())
            if not armedAt or not now or now < armedAt + SAMPLE_SECONDS - 1 then
                return usage
            end
            armedAt = nil
            sample()
        end
        arm()
        return usage
    end,
})

-- What sampling costs, said when it is turned on [verify].
local COST = "each memory sample may cause a brief stutter; CPU is sampled only with scriptProfile on, which "
    .. "costs frame rate while on; turn it off with /console scriptProfile 0 and a /reload."

-- `/battlehoned resources [on|off]`. The typed word is only compared. True when
-- it turned the switch on, so Core.lua asks for the first timer.
function ns.ResourcesCommand(word)
    if ns.state[RESOURCES] ~= usage then
        ns.Say("addon resource use is switched off with /battlehoned skip; /battlehoned unskip resources  turns it back on.")
        return
    end
    if word == "on" then
        usage.on = true
        if type(usage.sampled_at) ~= "table" then
            usage.sampled_at = {}
            usage.addons = {}
        end
        ns.Say("addon resource use: on; memory (and CPU where scriptProfile is 1) is sampled once a minute out of combat.")
        ns.Say(COST)
        return true
    elseif word == "off" then
        usage.on = false
        ns.Say("addon resource use: off; nothing more is sampled (/reload or log out to save that).")
    elseif word == "" then
        local cpu = "CPU not known yet (scriptProfile is read at the first sample of a session)"
        if usage.cpu == "on" then
            cpu = "CPU too (scriptProfile costs frame rate while on; turn it off with /console scriptProfile 0 and a /reload)"
        elseif usage.cpu == "off" then
            cpu = "memory only (CPU needs /console scriptProfile 1 and a /reload)"
        end
        local samples = type(usage.sampled_at) == "table" and #usage.sampled_at or 0
        ns.Say("addon resource use: " .. (usage.on and "on" or "off") .. ", " .. samples .. " samples, " .. cpu .. ".")
    else
        ns.Say("/battlehoned resources on  or  /battlehoned resources off")
    end
    return false
end
