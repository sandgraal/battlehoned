# Blizzard API replay fixtures (M7-01)

Replay fixtures for the character-import convenience client
(`@gse/wow-data/blizzard`). Tests replay these; nothing under
`packages/*/tests/` ever calls the live API (ADR-0009, AGENTS.md).

## Files

| File | Endpoint | Notes |
|---|---|---|
| `token-response.json` | `POST https://oauth.battle.net/token` | OAuth2 client-credentials response **shape only** — `access_token` and the `sub` account id are redacted to `<REDACTED>`. |
| `character-profile-summary.json` | `GET /profile/wow/character/{realm}/{name}` (namespace `profile-{region}`) | The Character Profile Summary the M4 wizard pre-fills from (`level`, `character_class`, `active_spec`). **Anonymized** — see below. |
| `character-specializations.json` | `GET /profile/wow/character/{realm}/{name}/specializations` (namespace `profile-{region}`) | The Character Specializations Summary the M7-04 wizard reads the active talent loadout from (`specializations[].loadouts[].selected_{class,spec,hero}_talents[].tooltip.spell_tooltip.spell.{id,name}`). **SYNTHETIC** — see below. |

## Provenance

- `token-response.json` / `character-profile-summary.json`: captured 2026-09-16
  with the owner's Blizzard API credentials
  (`BLIZZARD_CLIENT_ID` / `BLIZZARD_CLIENT_SECRET` in the gitignored `.env`)
  against a public US character, region `us`. Consent: `public-post` (public
  armory profile), identity removed before commit.
- `character-specializations.json`: **`synthetic`** (M7-04). Hand-built to the
  documented `character-specializations` shape because the owner's credentials
  were not available to record this endpoint; the `_provenance` field inside the
  file says so. Its spell ids are real Protection Warrior ids so name resolution
  against `@gse/wow-data` 12.1.0 is exercised honestly (Shield Slam 23922 and
  Devastate 20243 resolve; the talent-tree ids fall back to the bare number — the
  M4-05 talent-name gap). When a live capture is recorded, the recorder
  overwrites this file and drops the `_provenance` marker.
- No secret, no access token, and no personal character identity is committed in
  any of these files.

## Anonymization (what the recorder strips)

- Character name → `Adventurer`, `name_search` → `adventurer`.
- Realm name/slug/id and its reference href → `Test Realm` / `test-realm` / `1`.
- Character profile id → `1`.
- `guild` block and `last_login_timestamp` → dropped entirely.
- OAuth `access_token` and `sub` → `<REDACTED>`; the `Authorization` header is
  never captured.

The structural class / spec / level shape the wizard consumes is preserved
verbatim (`character_class`, `active_spec`, `level`).

## Re-record

One-time, local, network step (never run by CI or a test). From the repo root,
with the credentials present in `.env`:

```
pnpm --filter wow-data record-blizzard -- --region us --realm <realm-slug> --character <name>
```

The recorder (`packages/wow-data/scripts/record-blizzard-fixtures.ts`)
performs the OAuth2 flow, fetches the character, anonymizes and redacts, then
writes these files. Guards: `tests/blizzard-fixtures-no-secrets.test.ts` and
the gitleaks CI check.
