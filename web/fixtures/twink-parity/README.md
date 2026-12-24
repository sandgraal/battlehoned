Constructed (no gear): a class, a race and a level, run through
`twink.build_panel` by `scripts/dump_twink_parity.py` with the local CLI's
config and slot table over the recorded wago.tools tables of build
1.60.1.71542 (`lab/core/tests/fixtures/wago/`, byte copies of what battlehoned
cached; last run 2026-12-24, M31-09/10). Each sample file lists, per slot,
`[item id, suffix list id, score, required level]` for the best items, the
ForeverTwinking address, the next steps (`[slot, item id, other slot,
another]`) and the item each hand's step names. `steps-cases.json` holds
constructed panels for the hands and the one-of-a-kind rules, with the steps
Python computes from them. `tests/unit/twinkParity.test.ts` compares both with
the site; they hold no asset byte.
