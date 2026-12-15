# Opponent book fixtures (constructed)

`char-pvp.json` is **constructed demo data**, written by hand for M27-07 in the
shape of the `char pvp` report (`src/generated/reports.ts`). It is not a
capture: every opponent, fight and count in it is invented. The derived
`reports/char-pvp.json` comes from an install with no crew database, so it
holds no fight to draw.

In the demo, the opponent book of the first demo character reads this file and
the constructed `matches.json`. Its battleground totals are the sums of the
final matches there (6 played, 3 won, 3 lost; 23 killing blows, 13 deaths),
and its open-world totals are the sums of its three fights plus one encounter
with no killing blow.
