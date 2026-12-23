-- The combat-log switch (docs/LAB_PLAN.md §21.3; ADR-0026, notes of
-- 2026-11-22 and 2026-12-21): the addon turns the client's combat log on in
-- the open world, in a battleground, in an arena, in a dungeon and in a raid
-- (any instance), and off in a raid group outside an instance and after an
-- idle time in the open world, by time and place only. Nothing about other players or the PvP flag decides it.
--
-- The rule, at each check out of combat:
--   - in any instance (a battleground, an arena, a dungeon, a raid, or any
--     other kind the client names; M22-15, M30-08): on, whatever the idle
--     time. Dungeons and raids were off until M30-08: the owner's visit to
--     a dungeon left no boss fight in any log. On leaving, the place you
--     arrive in decides, and the idle time counts from the arrival;
--   - in a raid group outside an instance: off (the owner's rule of
--     2026-11-22, kept in M30-08; every instance logs whatever the group);
--   - in the open world outside a raid group: on, except after the addon turned it off for
--     idling there, when only the next fight turns it back on;
--   - the idle time (IDLE_MINUTES by default, a saved setting) with no combat
--     since the log went on or the last fight ended, in the open world: off.
-- Every instance wants the log on, and so does the open world, so a short
-- zone change at a dungeon door switches nothing. In combat it does one
-- thing only: at the start of a fight, a log it turned off for idling in the open world goes back on (so
-- the hit that started the fight is not in the log). A zone change in combat
-- is checked when the fight ends.
--
-- Boss fights (M30-08): independent of the log, the section keeps a short
-- list of the client's own ENCOUNTER_START, ENCOUNTER_END and BOSS_KILL
-- events (`bosses`: the encounter's id and name, difficulty and group size,
-- the time, whether it was a kill). The events may fire where the log writes
-- no encounter marker, but that is not confirmed, and both probably come from
-- the same client system, so one dungeon check answers both. It reads the event's own arguments and nothing else
-- from the client, each tested for a secret value first. The payloads are
-- [verify]: the repository's event list (forever_api/event.txt) names the
-- three events and gives no arguments.
--
-- `/battlehoned combatlog off` and `on` pause and resume the switch at once and
-- are saved in its record, which keeps the count, the last switch and `mine`
-- through them. It is also a section (`combatlog`): `/battlehoned skip combatlog`
-- stops every call at once, as for any section, and drops the record. The
-- record in BattlehonedCharDB says what it last did: a count and the time and
-- reason of the last switch, never anything the log holds. LoggingCombat is
-- the only thing it changes; the client writes the log, not the addon.
--
-- Not yet confirmed on the owner's client [verify]: that LoggingCombat exists
-- for addons there and a call from an addon switches the log, in and out of
-- combat; that LoggingCombat() with no argument answers true or false; that
-- the log stays on across /reload and across characters; IsInInstance in the
-- open world, and its second answer in an instance (INSTANCE_PLACES: pvp,
-- arena, party, raid; any other answer is an instance too, M22-15, M30-08);
-- the advancedCombatLogging setting's name; that
-- C_ChatInfo.IsLoggingCombat, read first since M21-11, answers addons with
-- the log's state and the advanced flag. Where LoggingCombat
-- is missing, or the log does not change when asked out of combat, the switch
-- is dormant for the session and says so once; a refusal in combat is
-- counted and tried again when the fight ends.

local _, ns = ...

local KEY = "combatlog"

-- The idle time with no combat before the addon turns its own log off, in
-- minutes: the default, and the bounds `/battlehoned combatlog idle` accepts.
local IDLE_MINUTES = 10
local IDLE_LEAST = 1
local IDLE_MOST = 120

-- What each event the section listens to asks of the switch. The two
-- BATTLEHONED_ names are the addon's own timers (ns.Wake), never client events:
-- the check FIRST_DELAY seconds after a loading screen, and the idle check.
-- PLAYER_ENTERING_WORLD itself only starts that timer, so a
-- `/battlehoned skip combatlog` typed in the first 15 s after login stops the
-- first call, as the first recording pass allows for every section.
local FIRST_DELAY = 15
local ENTER_EVENT = "BATTLEHONED_COMBATLOG_ENTER"
local IDLE_EVENT = "BATTLEHONED_COMBATLOG_IDLE"
local TRIGGERS = {
    PLAYER_ENTERING_WORLD = "arrive",
    BATTLEHONED_COMBATLOG_ENTER = "start",
    ZONE_CHANGED_NEW_AREA = "enter",
    GROUP_ROSTER_UPDATE = "enter",
    PLAYER_REGEN_DISABLED = "combat",
    PLAYER_REGEN_ENABLED = "calm",
    BATTLEHONED_COMBATLOG_IDLE = "idle",
}

-- The reasons a switch is made, as the record and the chat line give them.
local WHY_WORLD = "open world"
local WHY_COMBAT = "combat in the open world"
local WHY_INSTANCE = "entered an instance"
local WHY_DUNGEON = "entered a dungeon"
local WHY_RAID_INSTANCE = "entered a raid"
local WHY_RAID = "in a raid group"
local WHY_IDLE = "no combat for the idle time"
local WHY_BATTLEGROUND = "entered a battleground"
local WHY_ARENA = "entered an arena"
local WHY_KNOWN = {
    ["open world"] = true,
    ["combat in the open world"] = true,
    ["entered an instance"] = true,
    ["entered a dungeon"] = true,
    ["entered a raid"] = true,
    ["in a raid group"] = true,
    ["no combat for the idle time"] = true,
    ["entered a battleground"] = true,
    ["entered an arena"] = true,
}
-- The kinds of instance the client names, by IsInInstance's second answer
-- [verify], as `place` names them (M22-15, M30-08): the answer is read as a
-- key here, never as a unit. Any other answer is "instance".
local INSTANCE_PLACES = {
    pvp = "battleground",
    arena = "arena match",
    party = "dungeon",
    raid = "raid instance",
}
-- Where the log goes on, and why, as `place` names it.
local WHY_ON = {
    ["world"] = WHY_WORLD,
    ["battleground"] = WHY_BATTLEGROUND,
    ["arena match"] = WHY_ARENA,
    ["dungeon"] = WHY_DUNGEON,
    ["raid instance"] = WHY_RAID_INSTANCE,
    ["instance"] = WHY_INSTANCE,
}

-- Boss fights (M30-08): the client's own encounter events, kept as a short
-- list in the record. What each event does to the list.
local BOSS_EVENTS = {
    ENCOUNTER_START = "start",
    ENCOUNTER_END = "end",
    BOSS_KILL = "kill",
}
local MAX_BOSSES = 40
local BOSS_NAME_MAX = 128
-- A BOSS_KILL that came alone (no start seen) is the next ENCOUNTER_END's
-- entry only when the end follows within this many seconds.
local BOSS_KILL_END_SECONDS = 60
-- An entry with no end seen takes the next end or kill of its boss only when
-- it started at most this long ago: a fight is shorter, and a /reload in
-- the middle of one keeps it whole.
local BOSS_OPEN_SECONDS = 1800

-- Kept in the record, so they survive a /reload or a logout: read back from
-- the carried record at the first gather of the session.
local switches = 0
local lastAt = nil
local lastTo = nil
local lastWhy = nil
local idleMinutes = IDLE_MINUTES
-- The boss fights seen, oldest first, at most MAX_BOSSES (kept in the record).
local bosses = {}
-- The log is on because this addon turned it on (the log stays on across a
-- /reload [verify], and stays the addon's to turn off).
local mine = false
-- `/battlehoned combatlog off`: the switch does nothing until `on`.
local paused = false

-- This session only.
local loaded = false -- the carried record has been read
local started = false -- the first check after the loading screen has run
local ownSeen = false -- the addon's own log was seen on this session
local handsOff = false -- a log the addon turned on was turned off outside it
local dormant = nil -- why the switch does nothing this session
local refusedInCombat = 0 -- switches the game refused in combat
local retry = false -- a switch refused in combat, tried again when it ends
local idled = false -- turned off for idling in the open world, since the last loading screen
local waiting = false -- a check is owed (a loading screen, or a change in combat)
local active = nil -- time() the idle time counts from: switch on, fight start or end
local idleTimerAt = nil -- time() the last idle timer asked for ends
local arrivedAt = nil -- time() of the last loading screen
local fighting = false
local away = false -- the last check was in an instance
local logOn = nil -- the log's state at the last check
local advanced = nil -- Advanced Combat Logging at the last switch on
local stateFrom = nil -- the call that said the log's state at the last read (M21-11)
local advancedFrom = nil -- where `advanced` came from (M21-11)
local told = {}

local function sayOnce(name, text)
    if told[name] then
        return
    end
    told[name] = true
    ns.Say(text)
end

-- Whether the client is in combat now (a /reload in combat sends no
-- PLAYER_REGEN_DISABLED); false when it cannot say.
local function inCombatNow()
    if type(InCombatLockdown) ~= "function" then
        return false
    end
    local ok, locked = pcall(InCombatLockdown)
    return ok and locked == true
end

-- Boss fights (M30-08) ----------------------------------------------------

-- A value an event handed over, or nil when the client marks it secret (or
-- cannot say). `isSecret` is the client's issecretvalue, looked up in
-- `gather`; without it nothing is marked, as in Crew.lua.
local function plain(isSecret, value)
    if isSecret then
        local ok, hidden = pcall(isSecret, value)
        if not ok or hidden == true then
            return nil
        end
    end
    return value
end

-- A boss entry rebuilt from checked values only; nil without an id.
local function cleanBoss(entry)
    if type(entry) ~= "table" or type(entry.id) ~= "number" then
        return nil
    end
    local name = ns.String(entry.name)
    if name and (#name < 1 or #name > BOSS_NAME_MAX) then
        name = nil
    end
    return {
        id = ns.Number(entry.id),
        name = name,
        difficulty = ns.Number(entry.difficulty),
        size = ns.Number(entry.size),
        started_at = ns.Number(entry.started_at),
        ended_at = ns.Number(entry.ended_at),
        success = ns.Bool(entry.success),
        killed = ns.Bool(entry.killed),
    }
end

local function cleanBosses(list)
    local out = {}
    if type(list) ~= "table" then
        return out
    end
    for _, entry in ipairs(list) do
        local boss = cleanBoss(entry)
        if boss then
            out[#out + 1] = boss
        end
        if #out >= MAX_BOSSES then
            break
        end
    end
    return out
end

-- Whether `boss` can still take an event that comes `now` (one rule for the
-- end and the kill): an open entry (no end seen) that started at most
-- BOSS_OPEN_SECONDS ago, so one left open before a logout is not caught by a
-- later fight of the same boss; or, when `closed`, an entry that ended at
-- most BOSS_KILL_END_SECONDS ago and not in the future.
local function takes(boss, now, closed)
    if type(now) ~= "number" then
        return false
    end
    if boss.ended_at == nil then
        return type(boss.started_at) == "number"
            and now - boss.started_at >= 0
            and now - boss.started_at <= BOSS_OPEN_SECONDS
    end
    return closed
        and type(boss.ended_at) == "number"
        and now - boss.ended_at >= 0
        and now - boss.ended_at <= BOSS_KILL_END_SECONDS
end

-- The latest entry for encounter `id` that `takes` an event now.
local function latestBoss(id, now, closed)
    for index = #bosses, 1, -1 do
        local boss = bosses[index]
        if boss.id == id and takes(boss, now, closed) then
            return boss
        end
    end
    return nil
end

-- One encounter event: ENCOUNTER_START(id, name, difficulty, size),
-- ENCOUNTER_END(id, name, difficulty, size, success), BOSS_KILL(id, name)
-- [verify]. Only its own arguments are read, in or out of combat.
local function noteBoss(isSecret, kind, id, name, difficulty, size, success)
    local code = plain(isSecret, id)
    if type(code) == "number" then
        local now = ns.Number(time())
        local boss = nil
        local fresh = false
        if kind == "start" then
            boss = { id = code, started_at = now }
            fresh = true
        elseif kind == "end" then
            boss = latestBoss(code, now, false)
            if not boss then
                -- A BOSS_KILL that came just before this end, with no start,
                -- is this fight's entry, not a second kill.
                local seen = latestBoss(code, now, true)
                if seen and seen.killed == true and seen.success == nil and seen.started_at == nil then
                    boss = seen
                else
                    boss = { id = code }
                    fresh = true
                end
            end
            boss.ended_at = now
            -- `success` is 1 or 0 [verify]; a boolean is read the same.
            local flag = plain(isSecret, success)
            if flag == true or flag == 1 then
                boss.success = true
            elseif flag == false or flag == 0 then
                boss.success = false
            end
        else
            -- BOSS_KILL: the id and the name only. It joins this fight's
            -- open entry, or one that just ended and was not a wipe;
            -- otherwise it is an entry of its own.
            boss = latestBoss(code, now, true)
            if boss and boss.success == false then
                boss = nil
            end
            if not boss then
                boss = { id = code, ended_at = now }
                fresh = true
            end
            boss.killed = true
        end
        local text = plain(isSecret, name)
        if boss.name == nil and type(text) == "string" and #text >= 1 and #text <= BOSS_NAME_MAX then
            boss.name = text
        end
        local level = plain(isSecret, difficulty)
        if boss.difficulty == nil and type(level) == "number" then
            boss.difficulty = level
        end
        local group = plain(isSecret, size)
        if boss.size == nil and type(group) == "number" then
            boss.size = group
        end
        if fresh then
            bosses[#bosses + 1] = boss
            while #bosses > MAX_BOSSES do
                table.remove(bosses, 1)
            end
        end
    end
end

-- Reads what the carried record kept, once; and the idle time and the pause,
-- at every gather (`/battlehoned combatlog idle`, `off` and `on` change them in
-- the record).
local function readBack()
    local held = ns.state[KEY]
    if type(held) ~= "table" or type(held.absent) ~= "nil" then
        return
    end
    if type(held.idle_minutes) == "number" then
        idleMinutes = held.idle_minutes
    end
    -- Turned back on with `/battlehoned combatlog on`: the switch acts at once,
    -- without waiting for a loading screen.
    local was = paused
    paused = held.paused == true
    if was and not paused then
        started = true
        waiting = true
        -- Paused, no fight's start or end reached `run`: ask the client.
        fighting = inCombatNow()
    end
    if loaded then
        return
    end
    loaded = true
    if type(held.switches) == "number" then
        switches = held.switches
    end
    if type(held.last_at) == "number" then
        lastAt = held.last_at
    end
    if type(held.last_to) == "string" then
        lastTo = held.last_to
    end
    if type(held.last_why) == "string" then
        lastWhy = held.last_why
    end
    mine = held.mine == true
    bosses = cleanBosses(held.bosses)
end

-- The log's state as the client says it: true, false, or nil when it says
-- neither. M21-11: the documented C_ChatInfo.IsLoggingCombat first (its
-- first return; 71037 API documentation), else LoggingCombat() with no
-- argument, which has no entry there; `stateFrom` names the one that
-- answered, and is cleared when neither did. Both [verify].
local function logState()
    stateFrom = nil
    -- The one name of C_ChatInfo the addon reads (M21-11): tests/addon allows
    -- this lookup and no other use of the table, whose sends stay refused.
    local isLogging = ns.Fn(C_ChatInfo, "IsLoggingCombat")
    if isLogging then
        local okIs, onIs = pcall(isLogging)
        if okIs and type(onIs) == "boolean" then
            stateFrom = "IsLoggingCombat"
            return onIs
        end
    end
    local ok, on = pcall(LoggingCombat)
    if ok and type(on) == "boolean" then
        stateFrom = "LoggingCombat"
        return on
    end
    return nil
end

-- "battleground", "arena match", "dungeon", "raid instance", "instance",
-- "raid group" or "world"; nil when the client cannot say. IsInInstance's
-- second answer names the instance's kind (INSTANCE_PLACES) [verify]; any
-- other, or none, is an "instance". Every instance keeps the log on, whatever
-- the group. Outside an instance a raid group is its own place, where the
-- log stays off (the owner's rule of 2026-11-22, kept in M30-08).
local function place()
    if type(IsInInstance) ~= "function" then
        return nil
    end
    local okInstance, inside, kind = pcall(IsInInstance)
    if not okInstance or type(inside) ~= "boolean" then
        return nil
    end
    if inside then
        return type(kind) == "string" and INSTANCE_PLACES[kind] or "instance"
    end
    -- Asked only outside an instance, so a missing IsInRaid cannot stop the
    -- log inside one.
    if type(IsInRaid) ~= "function" then
        return nil
    end
    local okRaid, raid = pcall(IsInRaid)
    if not okRaid then
        return nil
    end
    if raid == true then
        return "raid group"
    end
    return "world"
end

-- Advanced Combat Logging: true, false, or nil when not known. M21-11: the
-- second return of C_ChatInfo.IsLoggingCombat (`advanced`) first, else the
-- advancedCombatLogging setting; `advancedFrom` names the one that answered.
-- Both [verify].
local function advancedOn()
    advancedFrom = nil
    -- The one name of C_ChatInfo the addon reads (M21-11): tests/addon allows
    -- this lookup and no other use of the table, whose sends stay refused.
    local isLogging = ns.Fn(C_ChatInfo, "IsLoggingCombat")
    if isLogging then
        local okIs, _, flag = pcall(isLogging)
        if okIs and type(flag) == "boolean" then
            advancedFrom = "IsLoggingCombat"
            return flag
        end
    end
    local get = ns.Fn(C_CVar, "GetCVar")
    if not get then
        return nil
    end
    local value = ns.Call(get, "advancedCombatLogging")
    if value == "1" then
        advancedFrom = "setting"
        return true
    elseif value == "0" then
        advancedFrom = "setting"
        return false
    end
    return nil
end

local function noted(to, why)
    switches = switches + 1
    lastAt = ns.Number(time())
    lastTo = to
    lastWhy = why
    ns.Say("combat log " .. to .. " (" .. why .. ").")
end

-- Asks for the idle check when the idle time is up, counted from `active`
-- (from now when no clock runs: after a /reload the addon's log is still on
-- with none). A timer already asked for that ends no later is enough: when it
-- ends early it asks again.
local function armIdle()
    local now = ns.Number(time())
    if not now then
        return
    end
    if not active then
        active = now
    end
    local due = active + idleMinutes * 60
    if idleTimerAt and idleTimerAt > now and idleTimerAt <= due then
        return
    end
    local wait = due - now
    if wait < 1 then
        wait = 1
    end
    if ns.Wake(KEY, wait, IDLE_EVENT) then
        idleTimerAt = now + wait
    end
end

-- Turns the log on or off, and checks that it changed. Returns false when
-- it did not: in combat the refusal is counted and tried again when the
-- fight ends; out of combat the switch is dormant for the session.
local function turn(on)
    pcall(LoggingCombat, on)
    if logState() == on then
        logOn = on
        return true
    end
    if fighting then
        refusedInCombat = refusedInCombat + 1
        retry = true
        return false
    end
    dormant = "the game did not switch the combat log when asked"
    sayOnce("refused", "the game did not switch the combat log when asked, so Battlehoned leaves it alone this session.")
    return false
end

local function turnOn(why)
    if not turn(true) then
        return
    end
    mine = true
    ownSeen = true
    idled = false
    active = ns.Number(time())
    noted("on", why)
    armIdle()
    -- The setting is read out of combat only.
    if fighting then
        return
    end
    advanced = advancedOn()
    if advanced == false then
        sayOnce("advanced", "Advanced Combat Logging is off; battlehoned reads more from the log with it on.")
    end
end

-- What the log should be after a check out of combat: "on", "off", or nil
-- to leave it as it is.
local function want(trigger, where)
    -- A raid group in the open world: off, as in the owner's rule of
    -- 2026-11-22.
    if where == "raid group" then
        return "off"
    end
    -- An instance is logged whole: the idle time leaves the log as it is
    -- there, and asks for no further idle check until the next fight.
    if where ~= "world" then
        if trigger == "idle" then
            return nil
        end
        return "on"
    end
    if trigger == "idle" then
        return "off"
    end
    if idled then
        return nil
    end
    return "on"
end

-- The check out of combat: on entering (a loading screen, a zone or group
-- change) and when the idle time is over.
local function check(trigger)
    local on = logState()
    if on == nil then
        dormant = "LoggingCombat gave no state"
        sayOnce("no state", "the game did not say whether the combat log is on, so Battlehoned leaves it alone this session.")
        return
    end
    logOn = on
    -- A log the addon turned on and finds off, after it was seen on this
    -- session: turned off outside Battlehoned. Found off at the first check of a
    -- session, a client restart ended it; that is no one's hand.
    if mine and on then
        ownSeen = true
    elseif mine and not on then
        mine = false
        if ownSeen then
            handsOff = true
            sayOnce("hands off", "the combat log was turned off outside Battlehoned; Battlehoned leaves it off until the next /reload or login.")
        end
    end
    local where = place()
    if where == nil then
        return
    end
    if where ~= "world" then
        idled = false
    elseif away then
        -- Back from an instance: the time spent there is not idle time.
        active = ns.Number(time())
    end
    away = where ~= "world" and where ~= "raid group"
    if handsOff then
        return
    end
    local wanted = want(trigger, where)
    if wanted == "on" and not on then
        turnOn(WHY_ON[where] or WHY_WORLD)
    elseif wanted == "on" and mine then
        armIdle()
    elseif wanted == "on" then
        sayOnce("already on", "the combat log was already on, not turned on by Battlehoned; Battlehoned leaves it on and will not turn it off.")
    elseif wanted == "off" and on and mine and turn(false) then
        mine = false
        idled = trigger == "idle"
        if where == "raid group" then
            noted("off", WHY_RAID)
        else
            noted("off", WHY_IDLE)
        end
    end
end

-- At the start of a fight: only a log the addon turned off for idling in the
-- open world goes back on.
local function resume()
    if not idled or handsOff then
        return
    end
    local on = logState()
    if on == false then
        turnOn(WHY_COMBAT)
    elseif on == true then
        -- Turned on outside Battlehoned meanwhile: not the addon's.
        idled = false
        logOn = true
    end
end

-- What one event or timer asks of the switch.
local function run(trigger)
    if trigger == "arrive" then
        idled = false
        arrivedAt = ns.Number(time())
        -- A check is owed until one runs: Core drops the timer below when it
        -- ends in combat, and the end of the fight then runs it.
        waiting = true
        -- The check runs FIRST_DELAY s after the loading screen; without a
        -- timer, at once.
        if ns.Wake(KEY, FIRST_DELAY, ENTER_EVENT) then
            return
        end
        trigger = "start"
    end
    -- Only the check after a loading screen starts the switch: a zone or
    -- group change in the first 15 s after login waits for it.
    if trigger == "start" then
        started = true
        trigger = "enter"
    end
    -- Core drops a timer that ends in combat: a fight that outlasts the first
    -- check's delay leaves that check to the end of the fight.
    if trigger == "calm" and not started and arrivedAt then
        local now = ns.Number(time())
        if now and now - arrivedAt >= FIRST_DELAY then
            started = true
        end
    end
    if not started then
        return
    end
    if trigger == "combat" then
        fighting = true
        active = ns.Number(time())
        resume()
    elseif trigger == "calm" then
        fighting = false
        active = ns.Number(time())
        -- The owed check first: a fight that ended in an instance or a raid
        -- group leaves the log off there, and the retry below finds the
        -- switch no longer idled.
        if waiting then
            waiting = false
            check("enter")
        end
        if retry then
            retry = false
            resume()
        end
        if mine then
            armIdle()
        end
    elseif trigger == "enter" then
        if fighting or inCombatNow() then
            waiting = true
        else
            waiting = false
            check("enter")
        end
    elseif trigger == "idle" then
        local now = ns.Number(time())
        if fighting or not now or not active then
            return
        end
        if now - active >= idleMinutes * 60 then
            check("idle")
        elseif mine then
            armIdle()
        end
    end
end

-- The section's record: what the switch did, never what the log holds. A
-- dormant session keeps what was carried and says why it did nothing.
local function record()
    return {
        idle_minutes = ns.Number(idleMinutes),
        switches = ns.Number(switches),
        last_at = ns.Number(lastAt),
        last_to = ns.String(lastTo),
        last_why = ns.String(lastWhy),
        mine = ns.Bool(mine),
        paused = paused or nil,
        log_on = ns.Bool(logOn),
        hands_off = ns.Bool(handsOff),
        advanced = ns.Bool(advanced),
        state_from = ns.String(stateFrom),
        advanced_from = ns.String(advancedFrom),
        dormant = ns.String(dormant),
        refused_in_combat = refusedInCombat > 0 and ns.Number(refusedInCombat) or nil,
        bosses = #bosses > 0 and cleanBosses(bosses) or nil,
    }
end

ns.Section({
    key = KEY,
    path = { KEY },
    events = {
        "PLAYER_ENTERING_WORLD",
        "ZONE_CHANGED_NEW_AREA",
        "GROUP_ROSTER_UPDATE",
        "PLAYER_REGEN_DISABLED",
        "PLAYER_REGEN_ENABLED",
        "ENCOUNTER_START",
        "ENCOUNTER_END",
        "BOSS_KILL",
    },
    immediate = true,
    -- What the last session kept, rebuilt from checked values; the first
    -- gather reads it back (readBack). A dormant session's record is carried
    -- the same way; its reason is not.
    carry = function(saved)
        local r = type(saved) == "table" and saved.combatlog or nil
        if type(r) ~= "table" or type(r.absent) ~= "nil" then
            return nil
        end
        local out = {}
        if type(r.switches) == "number" and r.switches >= 0 then
            out.switches = r.switches
        end
        if type(r.last_at) == "number" then
            out.last_at = r.last_at
        end
        if r.last_to == "on" then
            out.last_to = "on"
        elseif r.last_to == "off" then
            out.last_to = "off"
        end
        if type(r.last_why) == "string" and WHY_KNOWN[r.last_why] then
            out.last_why = r.last_why
        end
        if type(r.idle_minutes) == "number" and r.idle_minutes >= IDLE_LEAST and r.idle_minutes <= IDLE_MOST then
            out.idle_minutes = r.idle_minutes
        end
        if r.mine == true then
            out.mine = true
        end
        if r.paused == true then
            out.paused = true
        end
        local kept = cleanBosses(r.bosses)
        if #kept > 0 then
            out.bosses = kept
        end
        return out
    end,
    gather = function(event, ...)
        readBack()
        -- Boss fights: independent of the log, so also when the switch is
        -- dormant; `/battlehoned combatlog off` pauses them with the rest.
        local boss = BOSS_EVENTS[event]
        if boss then
            if not paused then
                local isSecret = type(issecretvalue) == "function" and issecretvalue or nil
                noteBoss(isSecret, boss, ...)
            end
            return record()
        end
        if dormant or paused then
            return record()
        end
        if type(LoggingCombat) ~= "function" then
            dormant = "LoggingCombat missing: the combat log is not switched"
            sayOnce("missing", "this game gives addons no combat-log switch, so Battlehoned does not turn the combat log on or off.")
            return record()
        end
        local trigger = TRIGGERS[event]
        if trigger then
            run(trigger)
        end
        return record()
    end,
})

-- `/battlehoned combatlog` with no word: the switch's state, in one line, from
-- its record. `off`: the section is switched off with `/battlehoned skip`.
function ns.CombatLogStatus(off)
    if off then
        ns.Say("the combat-log switch is switched off with /battlehoned skip; /battlehoned unskip combatlog  turns it back on.")
        return
    end
    local held = ns.state[KEY]
    if type(held) ~= "table" or type(held.absent) ~= "nil" then
        ns.Say("the combat-log switch has not run yet this session.")
        return
    end
    local minutes = type(held.idle_minutes) == "number" and held.idle_minutes or IDLE_MINUTES
    local count = type(held.switches) == "number" and held.switches or 0
    local text = "the combat-log switch is on: on in the open world and in every instance (battlegrounds, arenas, dungeons, raids), off in a raid group outside an instance and after "
        .. minutes
        .. " min with no combat in the open world; "
        .. count
        .. " switches"
    if held.paused == true then
        text = "the combat-log switch is off (/battlehoned combatlog on  turns it on); " .. count .. " switches"
    elseif type(held.dormant) == "string" then
        text = "the combat-log switch stopped switching this session: " .. held.dormant .. "; " .. count .. " switches"
    end
    if type(held.last_to) == "string" and type(held.last_why) == "string" then
        text = text .. ", the last " .. held.last_to .. " (" .. held.last_why .. ")"
    end
    if type(held.bosses) == "table" and #held.bosses > 0 then
        text = text .. "; " .. #held.bosses .. " boss fights kept"
    end
    ns.Say(text .. ".")
end

-- The settings page's reading of the same switch (M30-19): "on", "off" (paused
-- with `/battlehoned combatlog off`) or "unknown" before the section has run.
-- Every answer is a literal; the page never reads the record itself.
function ns.CombatLogState()
    local held = ns.state[KEY]
    if type(held) ~= "table" or type(held.absent) ~= "nil" then
        return "unknown"
    end
    if held.paused == true then
        return "off"
    end
    return "on"
end

-- `/battlehoned combatlog on|off`: resumes or pauses the switch at once, kept in
-- the record (saved at the next /reload or logout). Paused, the log is left
-- as it is; the count, the last switch and whether the log is Battlehoned's are
-- kept (a log turned on by hand while paused is taken as Battlehoned's after
-- `on` if Battlehoned's was on before). On resume Core.lua asks for a check at
-- once (out of combat; in combat, when the fight ends).
function ns.CombatLogSwitch(on)
    local held = ns.state[KEY]
    if type(held) ~= "table" or type(held.absent) ~= "nil" then
        ns.Say("the combat-log switch has not run yet this session; type it again in a moment.")
        return
    end
    if on then
        held.paused = nil
        ns.Say("the combat-log switch is on; it checks the combat log now (in combat, when the fight ends).")
    else
        held.paused = true
        ns.Say("the combat-log switch is off; the combat log is left as it is (/combatlog turns it off by hand).")
    end
end

-- `/battlehoned combatlog idle <minutes>`: the idle time, IDLE_LEAST to IDLE_MOST
-- whole minutes, kept in the record (saved at the next /reload or logout).
-- The typed text is read as a number only.
function ns.CombatLogIdle(text)
    local minutes = tonumber(text)
    if type(minutes) ~= "number" or minutes ~= math.floor(minutes) or minutes < IDLE_LEAST or minutes > IDLE_MOST then
        ns.Say("/battlehoned combatlog idle <minutes>, " .. IDLE_LEAST .. " to " .. IDLE_MOST .. ".")
        return
    end
    local held = ns.state[KEY]
    if type(held) ~= "table" or type(held.absent) ~= "nil" then
        ns.Say("the combat-log switch has not run yet this session; type it again in a moment.")
        return
    end
    held.idle_minutes = ns.Number(minutes)
    ns.Say("idle time " .. minutes .. " min; /reload or log out to save that.")
end
