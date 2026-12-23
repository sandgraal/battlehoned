Constructed (no gear): a class, a race and a level, run through the local
`battlehoned char upgrades`'s own path by `scripts/dump_twink_parity.py` over battlehoned's
cached wago.tools tables of build 1.60.1.71542 (one hand-run, M26-31). Each
file lists, per slot, `[item id, suffix list id, score, required level]` for
the best items and the ForeverTwinking address. `tests/unit/twinkParity.test.ts`
compares them with the site's own files; they hold no asset byte.
