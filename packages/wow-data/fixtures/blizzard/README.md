# Blizzard API replay fixtures (M7-01)

Replay fixtures for the character-import convenience client
(`@gse/wow-data/blizzard`). Tests replay these; nothing under
`packages/*/tests/` ever calls the live API (ADR-0009, AGENTS.md).

## Files

| File | Endpoint | Notes |
|---|---|---|
| `token-response.json` | `POST https://oauth.battle.net/token` | OAuth2 client-credentials response **shape only** — `access_token` and the `sub` account id are redacted to `<REDACTED>`. |
| `character-profile-summary.json` | `GET /profile/wow/character/{realm}/{name}` (namespace `profile-{region}`) | The Character Profile Summary the M4 wizard pre-fills from (`level`, `character_class`, `active_spec`). **Anonymized** — see below. |

## Provenance

- Captured 2026-09-16 with the owner's Blizzard API credentials
  (`BLIZZARD_CLIENT_ID` / `BLIZZARD_CLIENT_SECRET` in the gitignored `.env`)
  against a public US character, region `us`.
- Consent: `public-post` (public armory profile), identity removed before
  commit. No secret, no access token, and no personal character identity is
  committed.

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
