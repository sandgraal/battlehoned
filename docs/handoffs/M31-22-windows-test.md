# The Windows test: a checklist for the owner

*Amended 2026-12-25 (owner decision):* the owner skips this run, because the
laptop meant for it gets Ubuntu. The first friend on Windows is the first real
Windows PC, with steps 1 to 7, by 2027-01-05. The friend follows the guide, not
this page, and is told beforehand that something may go wrong. The rest of the
page stays for whoever runs it on a Windows PC later.

For the first real Windows PC, with v0.8.3. Go from top to bottom; stop at the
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
10. [ ] **Back up now**, on the Backups page, with the game closed. *See:* the button says it is done, and the new backup is in the list.
11. [ ] **Change one key.** On the keys page, give a spare key to something harmless and press Apply on my PC. *See:* the button says it is done. Start the game: the key works.
12. [ ] **Undo it.** Close the game, then press Undo the last change on the Backups page. If the button is not there, wait a minute and reload. *See:* the button says it is done. In the game, the key is back as it was.
13. [ ] **Restore** the backup from step 10. *See:* a new backup made just before, and the restore done.
14. [ ] **Ask while the game is running.** Start the game, press Back up now. *See:* it waits. Close the game. *See:* it runs by itself.

## Two computers, and coming back

15. [ ] **The Mac still works.** Sync on the Mac. *See:* the site has both computers' characters, and nothing from the PC is gone.
16. [ ] **Restart Windows.** *See:* the icon comes back by itself, with no black window.
17. [ ] **Replace the program.** Quit the companion from its icon. *See:* the icon goes away. If that takes a while, open its menu again: it says "Quitting after this step". Then run `uv tool install --python 3.12 --reinstall "battlehoned[tray]"` in PowerShell, then `battlehoned setup`. It replaces the program's files, as an upgrade does. *See:* no "Access is denied", and the icon is back.
18. [ ] **Health check.** Run `battlehoned doctor`. *See:* no problems. If there are some, `battlehoned doctor --redact` prints a version with names taken out, to send.

## After

Tell the conductor the step numbers that went wrong. Each becomes a ticket.
When steps 1 to 7 have passed, `docs/INSTALL.md`, the README, the release notes
and the guide say which steps were done on a real Windows PC, instead of that
nobody has run it on one. Steps 8 to 18 stay untested until someone runs them.

This was planned as a rehearsal. The test that counts is a friend or your brother
doing steps 1 to 7 alone, by 2027-01-05.
