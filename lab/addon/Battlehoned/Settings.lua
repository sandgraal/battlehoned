-- Battlehoned: the settings page (M30-19, owner request of 2026-12-22).
--
-- One page, "Battlehoned", in the game's own Options > AddOns list, with four
-- check boxes. Each box and its slash command are ONE switch: both call the
-- same function (Crew.lua, Core.lua, Diagnostics.lua), and the box shows the
-- true state each time the page is shown and after each click, never a copy.
-- Nothing here is saved. In combat, or when a state cannot be read, a click
-- changes nothing. A box whose section was switched off with
-- `/battlehoned skip` is greyed out and its tooltip says how to turn it back
-- on; the skip is never flipped from here.
--
--   1. Crew notes                    /battlehoned crew on | off
--   2. Automatic combat log          /battlehoned combatlog on | off
--   3. Keep a list of addon errors   /battlehoned errors on | off
--   4. Show example crew notes       /battlehoned crew example
--
-- The page is a plain frame and plain check buttons (no secure frame), built
-- once as this file loads (out of combat only), every client function tested
-- for first and the whole build inside pcall. After a /reload in combat it is
-- built when the fight ends (PLAYER_REGEN_ENABLED, through ns.On).

local _, ns = ...

local pageTried = false

local function inCombat()
    if type(InCombatLockdown) ~= "function" then
        return true
    end
    local ok, locked = pcall(InCombatLockdown)
    return not ok or locked ~= false
end

local function pageBuild()
    if pageTried then
        return
    end
    if inCombat() then
        return
    end
    pageTried = true
    if type(CreateFrame) ~= "function" then
        return
    end
    local modern = type(Settings) == "table"
        and type(Settings.RegisterCanvasLayoutCategory) == "function"
        and type(Settings.RegisterAddOnCategory) == "function"
    if not modern and type(InterfaceOptions_AddCategory) ~= "function" then
        return
    end
    local panel = CreateFrame("Frame")
    local title = panel:CreateFontString(nil, "ARTWORK", "GameFontNormalLarge")
    title:SetPoint("TOPLEFT", 16, -16)
    title:SetText("Battlehoned")

    -- One row: a check button and its label, 36 points below the last.
    local function row(index, text)
        local box = CreateFrame("CheckButton", nil, panel, "UICheckButtonTemplate")
        box:SetPoint("TOPLEFT", 16, -16 - 32 * index)
        -- A click on the label counts as a click on the box.
        box:SetHitRectInsets(0, -260, 0, 0)
        local label = panel:CreateFontString(nil, "ARTWORK", "GameFontHighlight")
        label:SetPoint("LEFT", box, "RIGHT", 4, 0)
        label:SetText(text)
        return box, label
    end
    local crewBox, crewLabel = row(1, "Crew notes")
    local logBox, logLabel = row(2, "Automatic combat log")
    local errorsBox, errorsLabel = row(3, "Keep a list of addon errors")
    local exampleBox, exampleLabel = row(4, "Show example crew notes")
    local note = panel:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
    note:SetPoint("TOPLEFT", 16, -16 - 32 * 5)
    note:SetJustifyH("LEFT")
    local combatNote = panel:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
    combatNote:SetPoint("TOPLEFT", 16, -16 - 32 * 6)
    combatNote:SetJustifyH("LEFT")
    combatNote:SetText("Switches do not change in combat.")

    -- What a box's tooltip adds for its state: how to turn a skipped section
    -- back on, or that the state cannot be read yet; nothing otherwise.
    local function stateTip(state, command)
        if state == "skipped" then
            return " Switched off with /battlehoned skip; /battlehoned unskip " .. command .. " turns it back on."
        elseif state ~= "on" and state ~= "off" then
            return " Its state cannot be read yet; try again in a moment."
        end
        return ""
    end

    -- The state of each box, from the one place that holds it.
    local function refresh()
        crewBox:SetChecked(ns.CrewBookIsOn())
        local log = ns.CombatLogBox(nil)
        logBox:SetChecked(log == "on")
        if log == "on" or log == "off" then
            logBox:Enable()
            logLabel:SetTextColor(1, 1, 1)
        else
            logBox:Disable()
            logLabel:SetTextColor(0.5, 0.5, 0.5)
        end
        local errs = ns.ErrorsState()
        errorsBox:SetChecked(errs == "on")
        if errs == "on" or errs == "off" then
            errorsBox:Enable()
            errorsLabel:SetTextColor(1, 1, 1)
        else
            errorsBox:Disable()
            errorsLabel:SetTextColor(0.5, 0.5, 0.5)
        end
        crewLabel:SetTextColor(1, 1, 1)
        exampleLabel:SetTextColor(1, 1, 1)
        exampleBox:SetChecked(ns.CrewExampleIsOn())
        if ns.CrewBookIsOn() then
            note:SetText(
                "The crew book is on. A player who is in it keeps their real lines; an entry with nothing to show, "
                    .. "or a name the game hides, gets the example."
            )
        else
            note:SetText("The crew book is off. The example still shows, and does not turn the book on or record anyone.")
        end
    end

    -- A click changes nothing in combat. Otherwise it calls the same function
    -- as the command, and the box then shows the true state.
    crewBox:SetScript("OnClick", function()
        if not inCombat() then
            ns.CrewBookSwitch(crewBox:GetChecked() == true)
        end
        refresh()
    end)
    logBox:SetScript("OnClick", function()
        if not inCombat() then
            if logBox:GetChecked() == true then
                ns.CombatLogBox("on")
            else
                ns.CombatLogBox("off")
            end
        end
        refresh()
    end)
    errorsBox:SetScript("OnClick", function()
        if not inCombat() then
            if errorsBox:GetChecked() == true then
                ns.ErrorsCommand("on")
            else
                ns.ErrorsCommand("off")
            end
        end
        refresh()
    end)
    exampleBox:SetScript("OnClick", function()
        if not inCombat() then
            ns.CrewExampleSwitch(exampleBox:GetChecked() == true)
        end
        refresh()
    end)

    -- Each tooltip is one plain sentence, built when it is shown so it says
    -- what is true then (how to turn a skipped section back on, or that its
    -- state cannot be read yet).
    local function tip(box, text)
        box:SetScript("OnEnter", function()
            if type(GameTooltip) == "table" then
                GameTooltip:SetOwner(box, "ANCHOR_RIGHT")
                GameTooltip:SetText(text(), 1, 1, 1, 1, true)
                GameTooltip:Show()
            end
        end)
        box:SetScript("OnLeave", function()
            if type(GameTooltip) == "table" then
                GameTooltip:Hide()
            end
        end)
    end
    tip(crewBox, function()
        return "Keeps a book of the players you group with, on this computer only; the same as /battlehoned crew on and off."
    end)
    tip(logBox, function()
        return "Turns the game's combat log on and off by itself as you move between the open world and instances; the same as /battlehoned combatlog on and off."
            .. stateTip(ns.CombatLogBox(nil), "combatlog")
    end)
    tip(errorsBox, function()
        return "Keeps a list of the errors your addons raise; the same as /battlehoned errors on and off, saved at the next /reload or logout."
            .. stateTip(ns.ErrorsState(), "errors")
    end)
    tip(exampleBox, function()
        return "Shows made-up crew notes when you hover a player on your side or an enemy player, until you turn it off or reload; nothing is saved or sent."
    end)

    panel:SetScript("OnShow", refresh)
    if modern then
        local category = Settings.RegisterCanvasLayoutCategory(panel, "Battlehoned")
        Settings.RegisterAddOnCategory(category)
    else
        panel.name = "Battlehoned"
        InterfaceOptions_AddCategory(panel)
    end
    refresh()
end

pcall(pageBuild)

-- After a /reload in combat there was no page; try once more when the fight
-- ends (the addon's own event handling; pageBuild builds at most once).
local function pageRetry()
    pcall(pageBuild)
end
ns.On("PLAYER_REGEN_ENABLED", pageRetry)
