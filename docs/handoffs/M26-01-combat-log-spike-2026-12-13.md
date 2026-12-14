# M26-01 combat-log spike: first results, 2026-12-13

These results come from the owner's own Forever client (build 1.60.1, macOS), on two nights of play: 2026-12-12 and 2026-12-13. They cover two live battlegrounds measured as they were played, plus the logs already on disk. The conductor read them only: nothing in the install was changed. They answer the go/no-go test of ADR-0050 (decision 2, and Consequences).

## How it was measured

- **The log file:** its size and change time, recorded every 5 seconds through two battlegrounds, Warsong Gulch (WSG) and Arathi Basin (AB).
- **The end of each match:** the lab-addon's own scoreboard save, read with `wowlab crew matches`. It gives WSG at 22:34:24 and AB at 23:07:48.
- **The flush points:** each event's byte offset in the log, compared with the file size at each write. That shows when each event reached disk.
- **Logging state:** it was on all session, as `ADVANCED_LOG_ENABLED,1` in the log shows. The owner never had to turn it on.

## Results

| Question | Answer |
|---|---|
| Must logging be turned on each session? | No. It was already on; every file starts with `COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1`. |
| When does the client write to disk? | When its buffer fills (every 5–70 s in a busy battleground), and otherwise about every 5 minutes. Turning logging off with `/combatlog` does **not** force a write. Logging out does. |
| How soon after the scoreboard are the match's last events on disk? | WSG: within 17 s (22:34:24 → written 22:34:41). AB: **122 s** (23:07:48 → written 23:09:50). The last seconds of a match are on disk fast only if the battleground is still busy enough to fill the buffer. |
| When does "left the battleground" (`ZONE_CHANGE`) reach disk? | WSG: 5 min after the port (22:34:42 → 22:39:41, the 5-minute timer). AB: at logout (23:09:51 → 23:11:15). |
| Can match boundaries be found? | Yes. `ZONE_CHANGE` with the battleground's name marks the start and the exit. Filter out very short blips: a 3-second "Warsong Gulch" segment appeared on 12-12, when the owner joined and left at once. There is no end-of-match event; the scoreboard time is in the lab-addon's save. |
| Do events at range reach the log? | Yes. Every player on the final scoreboard appeared in that match's log: WSG 19 of 19, AB 29 of 29. The log also names players who left or backfilled (31 and 83 distinct players). |
| Size per hour | 0.9–1.3 MB/h idle in a city, 3–6 MB/h mixed, about 10 MB/h in back-to-back battlegrounds. One 30-minute AB was about 8.5 MB. |
| Scoreboard rows (lab-addon) | Every name is "Name-Realm" (29 of 29 and 19 of 19). There is no GUID in the saved rows, and no unkeyed rows. |

**The owner's own matches,** counted from the log: WSG 12-13 won, 5 killing blows, 0 deaths. AB 12-13 won, 18 kills: 8 on players, 2 on pets, 8 on guardians named Hawk (corrected 2026-12-14, M26-06 review: the 18 were every `PARTY_KILL`, not killing blows on players), 8 deaths. Two earlier AB and WSG matches and long world-PvP sessions (Desolace, 101 party kills; Arathi Highlands) are also in the logs.

## The go/no-go verdict

The strict test was "a recap within 60 s of the match ending, in 3 of 3". It **passed 1 of 2**: the WSG recap could have been ready in 17 s, the AB one only after 122 s. The buffer, not wowlab, sets the delay, and no in-game command forces a write. A third match would not change that conclusion.

What is achievable, from these numbers:
- **A near-complete recap within about 60 s:** everything except the last seconds before the scoreboard, which arrive at the next write. That is up to about 2 minutes later, as in AB, or 5 at most.
- **A final recap** when the exit `ZONE_CHANGE` lands, or at logout: up to about 5 minutes.

So ADR-0050's loop holds with one change: the recap is **provisional first and final later**, and the page says which. The owner decides whether that change is acceptable, or whether the target becomes "final within 5 minutes".

## Still open

- Windows: these timings are from macOS. The buffer may behave differently on Windows, the companion's first platform.
- The other half of M26-01's checklist: arenas, and world PvP timing.
