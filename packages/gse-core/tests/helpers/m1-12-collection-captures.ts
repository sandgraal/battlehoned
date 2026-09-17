/**
 * Real GSE 3.3.33 collection captures embedded for the M1-12 graders (M0-04
 * capture pass, 2026-09-16). They are NOT committed as `fixtures/*.gse3` files
 * on purpose: `tests/codec-gse3.test.ts` requires every fixture file to appear
 * in the machine-read `## Index`, and the M1-08 index-driven round-trip grader
 * then requires every indexed collection to decode and round-trip — which none
 * of these do until the M1-12 decoder lands (and the Elfyau builder export
 * never will; see below). Embedding the real bytes here grades the behaviour
 * against genuine strings without tripping those merged graders. When M1-12 is
 * in place the two `owner` captures should be promoted to real fixtures via
 * `/fixture` (report / open questions).
 *
 * Provenance:
 * - COMPANION — owner Sangraal@Spirestone, GSE 3.3.33 build g942d137,
 *   WoW 12.1.0.69814, 2026-09-16. Byte-genuine client export (PII-free; the
 *   author is the owner's own character). Empty `Variables`/`Macros` groups as
 *   CBOR arrays; a game `Checksum` on the sequence.
 * - OWNER_BUNDLE — same capture session; the "all selected" bundle (13
 *   elements, all six block types, both game `Checksum`s). ANONYMISED: two
 *   `PRESCIENCE` macros targeted real character names, rewritten to
 *   `@party1` / `@party2`, then re-serialised with the reference CBOR writer,
 *   so its byte-level claims lean on the byte-genuine companion.
 * - ELFYAU — third-party wowlazymacros *builder* export (ADR-0012), TOC 120000.
 *   Source: https://tools.wowlazymacros.com/gse-builder?name=EA_DE_v0.1&class=evoker&specid=1467&author=Elfyau
 *   Author Elfyau (bio.link/elfyau). Its sequence member carries a builder
 *   `Macros` array in place of `Versions` — a builder quirk distinct from the
 *   client empty-group fix, out of scope for M1-12.
 *
 * These strings are read with the reference reader / the codec under test in
 * the graders; nothing here reaches the network.
 */

export const COMPANION =
  "!GSE3!VY89TsNAFISVIiUHSJeWAkSoIiosr382+KfYECgsocf6ObFi75rdt0jpzFECUS7B5TAJDd0UM9/MfEYd7BoN5YGvwNTw2q" +
  "DtwxSk0bZPggZbVORrp2jEBb45VBLtPo1EcOXrtgNVa/UVr9DYQdiPfeRJOqlD0P5C8gyxnApyVTWN0SBb7joMzybGpVbPl1wRmg" +
  "okFl5Z5soWA/wleuSFZy2SLU6c606tGQ3ZM5Y/IWw9Z8D2cYoEDAiOsb9BubWufXif3d3MyltZzecRwwpcQ6NQdCg5m4y/Q8/RRh" +
  "shQK0NQHMvutqgJa1wMXT/nZlcjFkGLf7/etqw8PMkCfwlz7Mf";

export const OWNER_BUNDLE =
  "!GSE3!vVjLbttGFI1jZJMi69ZZEegiMZDYlhI7VoCgkURKoixLiug4BmKjuB5eSayHM+zMUI3Slw2jQNu/iOO0BfoDBfol/Y9sCx" +
  "Qk9SBFE3lV2ZGc+zjnzL13BjyrejCkHOxzcxeEA4cU5XFlG4jg8s96u2NYZdNolo3f6/zwKyRqZ+ihsV0sd1o6AxdjFjUCCntcDI" +
  "tgDID6+Nn3usJnam/vc9nn3yjOqXI8rS1QEgcZwaurBKTSnj7scuLLW32k3i3GbQT74OlDl/sS+QBF8vtB3F93CGfXL7WefLrlAo" +
  "MehrDnl68xJavlMgRJ2KQl+SGS5Is3QfRAqGEugeUtmH9oWNNkCoXwPZXBbmqQpvZdRK2ZwPDIR0on6WMig3Cn4o82JP7tYOQ6Yl" +
  "r5+acE0/85S013pMt9lsV7sp6ifTlkXV+1RwZjwJevXYoDjhmYOhJfSGeAWSJPDFLZFiKNH6xKIhxPaRPLDudqJ2jeFZ2I+23hME" +
  "XZzRtNrkkPKdVgAA4N1m8sZyD8wKCVDkriZ1EaraaL5jgi1J0UKIUhigMtsr+6qkD0cGZT4/2ZbOJZb6m4F0KNwmQx/0jZmyWBoP" +
  "oa72oGZzJDqhmrtGTPI8k2Ex2QdJq0QrCRXBxoOuLYJkuE947XLlFHKhQO62kWAZpVAym7NLVhRK2ThDLjJi9q9OTMTrtkkJ5Dpr" +
  "JVKmYoECylSC9GnHtxJFdXfYnaU8Zdbt9inPSBMaQO6x1olsN6FG+XfKU404pSOlIBU+NaRYbuMPAMx1yIMihEEAqUAnI0FqJ7ai" +
  "WE+Fjp48dj/i2O0Hy6SH58lyM0P58jNDtsuwx+UBDPg5KoUHCzumHWLk3024jofgLRrBve7KC9/OZCzfDL6Iu55mwYFF1kqhwch9" +
  "dMC7/2A+nk2XbVMm6XuesBczh7WdtFIR3O5MmLapGo8OnccAOArSairVnK73a1GgrUA3UrkZFuEs72lsObShcI7hdtu8XkftUyvq" +
  "w+NveLUqKS+2GcFY/1dBXsTPhqPkE4KvoC5HFtGxXooOC3WrmP5Ej67tYgd38tZ+dJd3OzqmMXfKoWKpaHxNSXrvxdKfqqz4VlAe" +
  "sJAPrQ8hyBUnGG9apljMgsXbuiN8HFJNd2xXmmfIFFSkuUkyN5Hocy0eFV22SHvkPV5Kr+olLm7iGo10YDDpGOYdW3cNhBiiDxeK" +
  "zdryPtGtG+3dnI3d0oxIUzwsPq+qUrp/9GmoTvr2LPyQDrG4XCehSggx6CqoWaD4AuTkKJ07PStrX0yV+hndEGX+JZpUwdciQXY9" +
  "9eLcygW7+XX9u8EJ3ciyG6/H6kRoCLudBUb3DuNSyFXsVnoVc9KkrlAE0h28gXMlL88s/8kdXawuHCUcO0YuuF3J0LEzBz/rhaHR" +
  "ygkJgNb1otM3nE6fzhVTrAbO6eL5y8Z53N+r1lFdTGnbrzoGoZK7sro0avUOjdXA79S2b3rDYegp3RuuEeor0TnqlRl4Qfals4DM" +
  "4aefJoejcdXTu3GiDVY88GhXYzv5bfWCvkNvK5tfW7dyaz7I/ELMsV7kGue3ctnEepCTSdcNFc2w0GVlGQvqOQKK0bmcuGjh4yGx" +
  "lxUL4c/Tg4nv5LONmKMZ7O+pMLiE5HaXJedraB+UCj4RI0JWevQ4nr5VajYZR3zFbzPw==";

export const ELFYAU =
  "!GSE3!1VXLbtNAFKUgNhU/UMTCe0pjJ41LipBw/Eic2k3VhD5VVTfOTeJ2PDbjcdtkVRYs+Iy2gQ0s2bHhI/gEfqF7xnFCgmglxK" +
  "bCXthz53h8zj3HnstKBH0SQntobwHzoUUwPrdc8FgYnzsmwQAp18OE8jm7gW8SpB7GFzVTOzTMwxN5SRmOwW+vNmzaSnzCf61zYe" +
  "lh0AJ+XdE87oc0fjc0gxS88znHgXWRI8WgL+3TsAcsONhvI7QP5nMexDwev0vaD8L2KhC+6I3WWqSh1wNKkfi0eyAViiV5pfAiQ8" +
  "U9v3MrbiUvPxe4G2cliWGM/GU2KY3QirIormqpVDR4P8KMeNWmHNkJEC1vNEXV2sQIgQ+n9cIMehYyFv7hzoTfrDhjIxSr+ZJaEo" +
  "pVZVktTWz6cmdsX0UE+shuRv1hlyoLm1K7iiWlMNv1Wb+mvnycu/rPc5hpzL6q+xMx7+8gP1MLCiVFFUxX5GKxMEtvhvWDqzvP1T" +
  "+0fXE8vkXUOGn3R9OGE4aR0+AYWQkdIasbzA+Zz/vDX6Fzc0mM04jPchmzF5SUwvxfwZZvScWUzoTgb7Rq2b+c+0BMB1pIKgZ2IC" +
  "F8zRHdfx21gWN7PS/nVVnJryjLeVl+bm8jHGsJg/i86iIHAzh8qlaRRILT8XaP8yhezeVafriUFnJIOn1IKk0g4kViM3CwC17/0s" +
  "4KDeQ7XT1uleWgUI9O0dOcp36n7bfrqgJeWZseA/doLxBnZeB2y0d7IO5rRlrrFcu7Qdk9OjtNR+WB5g52y9uVQeOIn50e7/X13b" +
  "1dUXO1NQNjj/lRqnznSZ35XZ8CkSb7mZQxEmNuaQnvhcwyR9xrlYa5hSwWjy08+rHpAk2AZL+UtHchvTbWIcCZ3dBI27Gjp7fSM8" +
  "kiYjbuQYRsvlG1reaqqIVMsnyGUpkJV3rzmjOpmmJdKpIiNRLxcUwMmbMaEXq2sfDwq96s64/vzX3/1jRpJ2Qeiu01Eia0fCIeux" +
  "4loabXHcfUm3Z9/Sc=";
