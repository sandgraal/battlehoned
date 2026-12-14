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

## Sign-in answers (M26-09, constructed)

`userinfo.json`, `user-wow.json` and `user-wow-empty.json` are **constructed**,
like the rest: no recorded `/userinfo` or `/profile/user/wow` answer exists
(the owner has not registered a Battle.net client). They follow Blizzard's
documented OAuth `userinfo` (`sub`, `id`, `battletag`) and Profile API
`wow_accounts[].characters[]` shapes; the Forever character form (`name` plus
`surname`, no realm) follows the notes above. **Whether `/profile/user/wow`
lists Forever characters at all is [verify]** (M26-02); `user-wow-empty.json`
is the case where it does not, and the page then points the player at
claiming through the companion. The third character in `user-wow.json` has a
digit in its name and must be skipped.
