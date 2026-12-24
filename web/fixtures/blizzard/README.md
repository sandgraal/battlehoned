# Blizzard profile API answers (constructed)

The lookup (M26-10, `src/lib/blizzard.ts`) is graded on these answers. Tests
never ask Blizzard (ADR-0012): they hand these to the lookup through an
injected `fetch`.

**No answer here was recorded from the live service.** No recorded Blizzard
profile answer exists in the repository: the local tool's client
(`lab/core/tests/test_bnet.py`, M22-11) is graded on constructed answers too,
because the owner had no API client when it was built. These files follow
the same shapes, field for field, and that test's docstring is their
provenance:

- the token answer, the profile summary, the equipment and the character
  media follow Blizzard's documented World of Warcraft Profile API and OAuth
  client-credentials flow, as written from the documentation's field names;
- the Forever parts follow the community forum notes M22-11 cites: the
  namespace `profile-forever-us`, the path
  `/profile/wow/character/{first}-{second}`, `surname`, and no realm. The
  ruleset `{"key":…,"name":"Roleplay PvP","id":15}` (no slug) is the shape of
  the owner's saved fetch of 2026-11-30;
- the equipment rows carry **no `level`**: the owner's saved Forever fetches
  of 2026-12-08 have none (`wowlab_core.bnet.BnetItem`'s docstring). The page
  must show each item's level as missing, never work one out;
- the profile has **no `active_spec`**, constructed so the page shows a
  missing profile field too. Whether Forever's profile carries one is
  [verify];
- the names, item ids and item names are the demo character's
  (`../character/level-30/char-gear.json`); the character id, the guild id,
  the token and the render addresses are made up, shaped like Blizzard's.

An `@live` check against the service, run by the owner once the site's API
client exists, is what confirms or corrects these shapes.

| File | Answer to |
| --- | --- |
| `token.json` | `POST https://oauth.battle.net/token` |
| `profile.json` | `GET https://us.api.blizzard.com/profile/wow/character/sandgraal-rizzen?namespace=profile-forever-us&locale=en_US` |
| `equipment.json` | the same path with `/equipment` |
| `character-media.json` | the same path with `/character-media` |

`example-profile.json` and `example-equipment.json` are **constructed** too
(M31-05): the character `/search/example` shows. They follow the same shapes:
a level 29 Undead warlock, fully dressed in items of the recorded game tables
of 1.60.1.71542 that the site's level 29 lists score, most of them the listed
best and a few short of it.

## Sign-in answers (M26-09, constructed)

`userinfo.json`, `user-wow.json` and `user-wow-empty.json` are **constructed**,
like the rest: no recorded `/userinfo` or `/profile/user/wow` answer exists
(none was recorded when they were written). They follow Blizzard's
documented OAuth `userinfo` (`sub`, `id`, `battletag`) and Profile API
`wow_accounts[].characters[]` shapes; the Forever character form (`name` plus
`surname`, no realm) follows the notes above. **Whether `/profile/user/wow`
lists Forever characters at all is [verify]** (M26-02); `user-wow-empty.json`
is the case where it does not, and then nothing is claimed. The third character in `user-wow.json` has a
digit in its name and must be skipped.

## item-search.json (M27-25)

Constructed, not recorded: the Game Data API's item search answer
(`/data/wow/search/item`, `static-forever-us`) as Blizzard documents it. Item
ids and names are the common ones; the second row has no level fields and a
name holding markup and a right-to-left override, so the page is graded on
showing a missing field as missing and a name as text.

**[verify]** The item search answer follows Blizzard's retail documentation
(`/data/wow/search/item`, `results[].data`); the namespace `static-forever-{region}`
is from the community forum notes `bnet_games.toml` cites. Neither has been
seen in a real Forever answer. The fixture is constructed, not recorded
(ADR-0012's "recorded" cannot be met until the owner has the keys). Owner
`@live` check, run by hand: with `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET`
set, open `/lookup/items?region=us&q=linen` on a dev server. A list of items
confirms both; the "did not recognise" message means the namespace is wrong.

## Recorded answers (M26-23, M26-36)

`recorded/` is where `scripts/blizzard_capture.py` writes real, scrubbed
answers from the owner's own run, with a generated `README.md` of provenance
rows and a `manifest.json` (file, request, status, SHA-256). It does not exist
until the owner has run the tool; the constructed files above stay beside it
and keep grading the tests until then. When it exists,
`tests/unit/blizzardRecorded.test.ts` and `lab/core/tests/test_bnet_recorded.py`
replay it. Run (in the owner's own terminal, client exported, never in CI):

    uv run python scripts/blizzard_capture.py --character Sandgraal-Rizzen \
        --item-search linen --item-search "linen cloth" --user
