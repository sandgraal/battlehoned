-- Addon errors and resource use (ADR-0047, M25-23): two sections, each its
-- own switch.
--
-- `errors` (on by default; `/wowlab errors off` pauses it, `/wowlab skip
-- errors` drops it): every Lua error the client's error handler sees, kept as
-- its message, its stack, the addon folder the message (or else the stack)
-- names, a count, and the time() it was first and last seen. The handler is
-- chained: wowlab's is set with seterrorhandler at ADDON_LOADED, and the one
-- it replaced (the default UI's, or BugSack's) is always called after it with
-- the same arguments, so every other handler still sees every error. What
-- wowlab does with an error runs through pcall, so a failure in it never
-- hides the original error. An addon that keeps the handler to itself
-- (BugGrabber is believed to replace seterrorhandler [verify]) leaves
-- `handler = "refused"`; one that sets its own later leaves "replaced" at the
-- next gather. Bounded so the file cannot balloon: one entry per distinct
-- message and stack (a repeat only counts), at most MAX_ERRORS entries (the
-- one seen longest ago is dropped first, counted in `dropped`), a message
-- cut at MAX_MESSAGE bytes and a stack at MAX_STACK. Kept across sessions
-- until `/wowlab errors clear`. An error is recorded in combat too: the
-- handler reads only the error itself, debugstack and time(), and calls no
-- other client function. An error value that is secret, or that cannot be
-- tested, is counted in `secret` and not kept.
--
-- `resources` (off by default; `/wowlab resources on`): per-addon memory
-- (GetAddOnMemoryUsage, KiB) and, only where the scriptProfile setting is
-- already "1", CPU (GetAddOnCPUUsage, milliseconds since the UI loaded),
-- sampled at most once every SAMPLE_SECONDS seconds, out of combat only, for
-- loaded addons. The addon never turns scriptProfile on. History: the last
-- MAX_SAMPLES samples of this session (`sampled_at`), each addon's values
-- aligned to the end of that list (an addon loaded later has a shorter
-- list), at most MAX_ADDONS addons. A session's first sample replaces what
-- the last session kept.
--
-- What stays out: no chat, no other player's data, nothing sent. The record
-- is in WowLabCharDB, read by the Lab as data (L3).

local _, ns = ...

local ERRORS = "errors"
local RESOURCES = "resources"

-- Errors' bounds (ADR-0047: 200 distinct errors, 4 KiB per stack).
local MAX_ERRORS = 200
local MAX_STACK = 4096
local MAX_MESSAGE = 2048
local MAX_ADDON_NAME = 64

-- Resources' bounds (ADR-0047: at most once a minute, at most 60 samples).
local SAMPLE_SECONDS = 60
local MAX_SAMPLES = 60
local MAX_ADDONS = 200
local SAMPLE_EVENT = "WOWLAB_RESOURCES_SAMPLE"

-- Errors -----------------------------------------------------------------------

-- The live record: Core.lua's ns.state.errors is this table from the first
-- gather on, and ns.Write puts this same table into WowLabCharDB, so what the
-- PLAYER_LOGOUT gather (after Core.lua's write) adds is saved too.
local store = { handler = "not set", seen = 0, dropped = 0, list = {} }
-- Each entry by its message, then by its stack ("" for none); never saved.
local byMessage = {}
-- The handler this one replaced, called after it with the same arguments.
local previous = nil
-- wowlab's handler as the client gave it back, to tell whether it is still set.
local mine = nil
local installed = false
-- What the handler caught since the last gather, each { message, stack,
-- first seen, count, last seen } (the last only once it repeats): a repeat
-- of the entry before is only counted. At most MAX_PENDING entries; any more
-- are counted in `missed` and not kept.
local MAX_PENDING = 100
local pending = {}
local missed = 0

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
    if type(folder) ~= "string" then
        return nil
    end
    return string.sub(folder, 1, MAX_ADDON_NAME)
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
    if secret(message) or secret(stack) then
        store.secret = math.floor((type(store.secret) == "number" and store.secret or 0) + count)
        return
    end
    local text = "(an error value that is not text)"
    if type(message) == "string" then
        text = string.sub(message, 1, MAX_MESSAGE)
    end
    local trace = nil
    if type(stack) == "string" then
        trace = string.sub(stack, 1, MAX_STACK)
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

-- Moves what the handler queued into the record. The first time a session,
-- and after `/wowlab errors clear`, it indexes the kept entries first.
local indexed = false
local function drain()
    if store.cleared then
        store.cleared = nil
        pending = {}
        missed = 0
        byMessage = {}
    end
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

-- Queues one error for the gather, outside every section. It cannot raise
-- (the cuts run through pcall, the rest is a table and a count), so the
-- handler below calls it directly and a failure here never hides the error. What is
-- queued is a cut copy of the message and the stack, never the values the
-- client passed (an error may be a table); a repeat of the last queued error is only counted.
-- Nothing is queued once the section is switched off (Core.lua then forgets
-- the record) or paused.
local function queue(message, stack)
    if store.paused or ns.state[ERRORS] ~= store then
        return
    end
    local text, trace = nil, nil
    if type(message) == "string" then
        local ok, cut = pcall(string.sub, message, 1, MAX_MESSAGE + 1)
        if ok and type(cut) == "string" then
            text = cut
        end
    end
    if type(stack) == "string" then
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

-- Sets the handler once a session, chained to the one in place. The handler
-- is written here, where it is handed to the client. It runs outside every
-- section, so it does as little as it can: it takes the stack, queues the
-- error, and always hands it, unchanged, to the handler it
-- replaced. The queue is read by the section's gather.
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
        queue((...), stack)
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
    end
end

-- Whether wowlab's handler is still the one the client calls.
local function stillSet()
    if store.handler ~= "chained" then
        return
    end
    local ok, now = pcall(geterrorhandler)
    if ok and now ~= mine then
        store.handler = "replaced"
    end
end

-- One saved entry, rebuilt from checked values and the bounds, or nil.
local function carried(entry)
    if type(entry) ~= "table" or type(entry.message) ~= "string" then
        return nil
    end
    local out = { count = 1 }
    local message = string.sub(entry.message, 1, MAX_MESSAGE)
    if type(message) == "string" then
        out.message = message
    end
    if type(entry.stack) == "string" then
        local stack = string.sub(entry.stack, 1, MAX_STACK)
        if type(stack) == "string" then
            out.stack = stack
        end
    end
    if type(entry.addon) == "string" then
        local addon = string.sub(entry.addon, 1, MAX_ADDON_NAME)
        if type(addon) == "string" then
            out.addon = addon
        end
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
    -- Set on entering the world (on the event itself: the handler must be in
    -- place early, and setting it reads nothing of the game); the queue is
    -- read at each loading screen, at the end of each fight, on the first
    -- pass, on `/wowlab save`, and at logout.
    events = { "PLAYER_ENTERING_WORLD", "PLAYER_REGEN_ENABLED", "PLAYER_LOGOUT" },
    immediate = true,
    on_world = true,
    not_gathered = "the error handler was not set this session",
    -- At ADDON_LOADED: what the last session kept, rebuilt from checked
    -- values and the bounds.
    carry = function(saved)
        local r = type(saved) == "table" and saved.errors or nil
        if type(r) ~= "table" or type(r.absent) ~= "nil" then
            return nil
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
        return store
    end,
    gather = function()
        install()
        stillSet()
        drain()
        return store
    end,
})

-- `/wowlab errors [on|off|clear]`. The typed word is only compared.
function ns.ErrorsCommand(word)
    if ns.state[ERRORS] ~= store then
        ns.Say("addon errors are switched off with /wowlab skip; /wowlab unskip errors  turns them back on.")
        return
    end
    if word == "off" then
        store.paused = true
        ns.Say("addon errors: off; nothing more is kept (/wowlab errors on  turns them on).")
    elseif word == "on" then
        store.paused = nil
        ns.Say("addon errors: on (the handler is set at the next loading screen or fight's end if it was not).")
    elseif word == "clear" then
        store.cleared = true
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
    else
        ns.Say("/wowlab errors on  or  /wowlab errors off  or  /wowlab errors clear")
    end
end

-- Resources --------------------------------------------------------------------

-- The live record, as for errors. `on` is the switch, saved; off by default.
local usage = { on = false }
-- time() a sample timer was last asked for; a timer that ends in combat is
-- dropped (Core.lua's wake), so the next end of combat asks again.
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
    if armedAt and now and now < armedAt + SAMPLE_SECONDS + 5 then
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
        usage.cpu = ns.String(profiling())
    end
    if type(UpdateAddOnMemoryUsage) == "function" then
        pcall(UpdateAddOnMemoryUsage)
    end
    local cpu = usage.cpu == "on" and type(GetAddOnCPUUsage) == "function"
    if cpu and type(UpdateAddOnCPUUsage) == "function" then
        pcall(UpdateAddOnCPUUsage)
    end
    usage.sampled_at[#usage.sampled_at + 1] = ns.Number(time())
    local rows = {}
    for _, row in ipairs(usage.addons) do
        rows[row.name] = row
    end
    for i = 1, math.min(total, MAX_ADDONS * 2) do
        local name = ns.Call(info, i)
        if type(name) == "string" and not secret(name) and ns.Call(isLoaded, i) == true then
            local row = rows[name]
            if not row and #usage.addons < MAX_ADDONS then
                row = { name = ns.String(string.sub(name, 1, MAX_ADDON_NAME)), kib = {} }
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
                if type(row) == "table" and type(row.name) == "string" then
                    local out = {
                        name = ns.String(string.sub(row.name, 1, MAX_ADDON_NAME)),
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
            armedAt = nil
            sample()
        end
        arm()
        return usage
    end,
})

-- `/wowlab resources [on|off]`. The typed word is only compared. True when
-- it turned the switch on, so Core.lua asks for the first timer.
function ns.ResourcesCommand(word)
    if ns.state[RESOURCES] ~= usage then
        ns.Say("addon resource use is switched off with /wowlab skip; /wowlab unskip resources  turns it back on.")
        return
    end
    if word == "on" then
        usage.on = true
        if type(usage.sampled_at) ~= "table" then
            usage.sampled_at = {}
            usage.addons = {}
        end
        ns.Say("addon resource use: on; memory (and CPU where scriptProfile is 1) is sampled once a minute out of combat.")
        return true
    elseif word == "off" then
        usage.on = false
        ns.Say("addon resource use: off; nothing more is sampled (/reload or log out to save that).")
    elseif word == "" then
        local cpu = usage.cpu == "on" and "CPU too" or "memory only (CPU needs /console scriptProfile 1 and a /reload)"
        local samples = type(usage.sampled_at) == "table" and #usage.sampled_at or 0
        ns.Say("addon resource use: " .. (usage.on and "on" or "off") .. ", " .. samples .. " samples, " .. cpu .. ".")
    else
        ns.Say("/wowlab resources on  or  /wowlab resources off")
    end
    return false
end
