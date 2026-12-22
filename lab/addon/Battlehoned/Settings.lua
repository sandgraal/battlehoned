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
-- for first and the whole build inside pcall. No event is registered.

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
        local label = panel:CreateFontString(nil, "ARTWORK", "GameFontHighlight")
        label:SetPoint("LEFT", box, "RIGHT", 4, 0)
        label:SetText(text)
        return box
    end
    local crewBox = row(1, "Crew notes")
    local logBox = row(2, "Automatic combat log")
    local errorsBox = row(3, "Keep a list of addon errors")
    local exampleBox = row(4, "Show example crew notes")
    local note = panel:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
    note:SetPoint("TOPLEFT", 16, -16 - 32 * 5)
    note:SetJustifyH("LEFT")

    local function skipped(command)
        return "Switched off with /battlehoned skip. /battlehoned unskip " .. command .. " turns it back on."
    end

    -- The state of each box, from the one place that holds it.
    local function refresh()
        crewBox:SetChecked(ns.CrewBookIsOn())
        local log = ns.CombatLogBox(nil)
        logBox:SetChecked(log == "on")
        if log == "on" or log == "off" then
            logBox:Enable()
        else
            logBox:Disable()
        end
        local errs = ns.ErrorsState()
        errorsBox:SetChecked(errs == "on")
        if errs == "on" or errs == "off" then
            errorsBox:Enable()
        else
            errorsBox:Disable()
        end
        exampleBox:SetChecked(ns.CrewExampleIsOn())
        if ns.CrewBookIsOn() then
            note:SetText("The crew book is on. A player who is in it keeps their real lines in the example.")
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

    -- Each tooltip is one plain sentence (the skipped boxes say how to turn
    -- the section back on).
    local function tip(box, text)
        box:SetScript("OnEnter", function()
            if type(GameTooltip) == "table" then
                GameTooltip:SetOwner(box, "ANCHOR_RIGHT")
                GameTooltip:SetText(text, 1, 1, 1, 1, true)
                GameTooltip:Show()
            end
        end)
        box:SetScript("OnLeave", function()
            if type(GameTooltip) == "table" then
                GameTooltip:Hide()
            end
        end)
    end
    tip(
        crewBox,
        "Keeps a book of the players you group with, on this computer only; the same as /battlehoned crew on and off."
    )
    tip(
        logBox,
        "Turns the game's combat log on and off by itself as you move between the open world and instances; the same as /battlehoned combatlog on and off. "
            .. skipped("combatlog")
    )
    tip(
        errorsBox,
        "Keeps a list of the errors your addons raise; the same as /battlehoned errors on and off, saved at the next /reload or logout. "
            .. skipped("errors")
    )
    tip(
        exampleBox,
        "Shows made-up crew notes when you hover a player, until you turn it off or reload; nothing is saved or sent."
    )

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
