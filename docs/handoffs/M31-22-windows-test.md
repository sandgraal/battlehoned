# The Windows test: a checklist for the owner

*Dropped by the owner on 2026-12-28 (ADR-0050, amendment of that date). Kept in
case the owner wants it; nobody should ask for it.*

*Amended 2026-12-25 (owner decision, replacing an earlier one of that day):* the
owner runs this after all, in a Windows 11 virtual machine on their Ubuntu
laptop, by 2027-01-05. No friend is asked to be the first on Windows. The owner
plays the game on Ubuntu itself, through Proton or Wine; that is not part of
this test, because Battlehoned would run there as a Linux program.

## In a virtual machine

- Install Windows 11 in the virtual machine, and take a snapshot of the machine
  before step 2, so that the setup can be tried again from a clean Windows.
- The game may not start there, because it needs the graphics card. Then do this
  instead of step 1:
  1. With the game closed, copy the addon's folder
     `_forever_/Interface/AddOns/Battlehoned` from the Mac's game into the same
     place in the Ubuntu game. Without the addon the characters have no record,
     and nothing about them reaches the site.
  2. On Ubuntu, log in on a character with the addon on and wait for
     "Battlehoned: combat log on" in chat. Play a few minutes and fight
     something: the realm is known only from the combat log, and without it
     nothing is sent. Log out and close the game.
  3. Copy the whole `World of Warcraft` folder into the virtual machine, to
     `C:\World of Warcraft`. Not into Program Files: Windows may refuse changes
     to a folder copied there by hand.
- Use a character that the Mac's game has not been logged in on, if you can. Then
  what the site shows for it in steps 8 and 9 came from the virtual machine.
- **Quit the companion on the Mac before step 10**, and start it again at step 15.
  A change queued on the site goes to whichever computer asks first.
- Without a running game, leave out steps 6, 7 and 14 and the last part of steps
  11 and 12 (looking at the key in the game). Write them down as not done.
- A virtual machine shows that Battlehoned works on Windows. It does not show how
  the game and Battlehoned get on together there, unless the game runs in it, nor
  whether someone new can set it up alone.

## The test

For the first run on real Windows, with v0.8.4. Go from top to bottom; stop at the
first thing that goes wrong. Allow an hour, with a short play session in it.
Copy what the window says, or take a screenshot, and note the step number.
Before you send either, check that it does not show the setup line: that line
logs a computer in to your account.

Follow the guide's [Start here](https://github.com/sandgraal/battlehoned/wiki/Start-Here)
for the words of each step, as a friend would. Anything you had to work out for
yourself is a finding too.

Use your own Battle.net account, the one your Mac is connected to.

## Set up (time it: the goal is under 30 minutes)

1. [ ] **Install the game and play a minute.** Log in once on a character, then log out and close the game.
2. [ ] **Sign in** at battlehoned.com. *See:* your characters.
3. [ ] **Set up.** On My account, open "Set up another computer" (your Mac is already connected, so it is folded; a friend sees it open). Choose Windows PowerShell, press Make my setup line, and paste the line into PowerShell. *See:* "Step 1 of 4" to "Step 4 of 4". Say yes to the addon, the game's data, sending and the companion.
4. [ ] **Both computers are listed.** On the site, open More, then Sync and setup. *See:* two computers under Your computers, one of them added today. They have no names.
5. [ ] **The icon** is by the clock, perhaps behind the `^`. Right-click it. *See:* Pause, Sync now, Open the site, Quit.

## Play

6. [ ] **Log in with the addon on.** *See:* "Battlehoned: combat log on" in chat after about 15 seconds.
7. [ ] **Play a few minutes, log out, close the game.** One battleground, if you have the time. *See, within a few minutes and with nothing typed:* the character's gear on the site, and the battleground under Matches.

## Use it

8. [ ] **Gear.** Open the character and its gear page. *See:* next steps that make sense for that character.
9. [ ] **Talents.** *See:* the talent tree, with nothing typed.
10. [ ] **Back up now**, on the Backups page, with the game closed and the Mac's companion not running. *See:* the button says it is done, and the new backup is in the list.
11. [ ] **Change one key.** On the keys page, give a spare key to something harmless and press Apply on my PC. *See:* the button says it is done. Start the game: the key works.
12. [ ] **Undo it.** Close the game, then press Undo the last change on the Backups page. If the button is not there, wait a minute and reload. *See:* the button says it is done. In the game, the key is back as it was.
13. [ ] **Restore** the backup from step 10. *See:* a new backup made just before, and the restore done.
14. [ ] **Ask while the game is running.** Start the game, press Back up now. *See:* it waits. Close the game. *See:* it runs by itself.

## Two computers, and coming back

15. [ ] **The Mac still works.** Start the companion on the Mac again and choose Sync now. *See:* the site has both computers' characters, and nothing from the PC is gone.
16. [ ] **Restart Windows.** *See:* the icon comes back by itself, with no black window.
17. [ ] **Replace the program.** Quit the companion from its icon. *See:* the icon goes away. If that takes a while, open its menu again: it says "Quitting after this step". Then run `uv tool install --python 3.12 --reinstall "battlehoned[tray]"` in PowerShell, then `battlehoned setup`. It replaces the program's files, as an upgrade does. *See:* no "Access is denied", and the icon is back.
18. [ ] **Health check.** Run `battlehoned doctor`. *See:* no problems. If there are some, `battlehoned doctor --redact` prints a version with names taken out, to send.

## After

Tell the conductor the step numbers that went wrong. Each becomes a ticket.
Afterwards `docs/INSTALL.md`, the README, the release notes and the guide say
which steps were done, and that it was Windows in a virtual machine, instead of
that nobody has run it on a real Windows PC. A step that was left out stays
untested.

Whether someone new can set it up alone is the friend test, until 2027-01-26
(`docs/ROADMAP.md`).
