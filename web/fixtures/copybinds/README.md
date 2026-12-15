# Copy-keys fixtures (M27-14)

The pair the key diff is tested against is M26-11's real `../reports/char-binds.json`
and `char-macros.json` (this character) and the two files here (the other one).

Both files here are **constructed**: written by a one-off script from those real
rows (their `type` and `schema_version` kept), not captured. They describe a
made-up character, `Constructed-Example`, whose keys differ in each way the diff
treats differently: two swapped keys, a new key, a command this character's
record does not list, a spell bound straight to a key, a cleared key, unchanged
keys, one macro this character already has, one new one, one cut off and one
account macro. In the demo (no database) the Keybinds page offers it as
"Constructed example".
