import { CLASS_COLORS } from "@gse/ui-tokens";
import { CURRENT_GAME_VERSION, specDisplayName } from "@gse/wow-data";
import Link from "next/link";

import { countSpecs, groupSpecsByClass } from "@/lib/group-specs";

/**
 * Landing page. A server component: it renders the spec list from
 * `@gse/wow-data` at build time and ships no JavaScript for it.
 *
 * The copy here is held to `docs/PRODUCT.md`: it says what the tool does and
 * what GSE cannot do, and claims nothing about reacting to combat.
 */
export default function HomePage() {
  const groups = groupSpecsByClass();
  const specCount = countSpecs(groups);

  return (
    <main className="mx-auto w-full max-w-4xl px-5 py-12 sm:px-8">
      <header className="mb-10">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">GSE-Architect</h1>
        <p className="mt-3 max-w-2xl text-base text-fg-muted sm:text-lg">
          Build, validate and export Gnome Sequencer Enhanced macros — and see the step count and
          the exact lines they compile to before you paste them in game.
        </p>
        <p className="mt-4 max-w-2xl rounded-md border border-line bg-surface p-4 text-sm text-fg-muted">
          <strong className="font-semibold text-fg">What GSE does and does not do.</strong> A GSE
          sequence is a fixed list of macro lines that advances one step per click. It cannot read
          buffs, cooldowns, resources, health or how many enemies are in front of you — no addon
          can. A &ldquo;priority&rdquo; is weighting decided out of combat, not a decision made
          during it. What this tool can promise is a macro that imports first time, compiles inside
          the game&rsquo;s limits, and does not stall on a spell you have not learned yet.
        </p>
        <p className="mt-4">
          <Link
            href="/workspace"
            className="inline-flex items-center rounded-md border border-line bg-surface px-4 py-2 text-sm font-semibold text-fg hover:border-line-strong"
          >
            Open your workspace
          </Link>
        </p>
      </header>

      <section aria-labelledby="specs-heading">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-3">
          <h2 id="specs-heading" className="text-xl font-semibold">
            Specializations
          </h2>
          <p className="text-sm text-fg-muted">
            <span data-testid="spec-count">{specCount}</span> specs across {groups.length} classes ·
            game data {CURRENT_GAME_VERSION}
          </p>
        </div>

        <ul className="space-y-6">
          {groups.map(({ wowClass, specs }) => {
            const color = CLASS_COLORS[wowClass.classId];
            return (
              <li key={wowClass.classId} data-testid="class-group">
                <h3
                  className="text-sm font-semibold tracking-wide uppercase"
                  style={{ color: color?.onDark }}
                >
                  {wowClass.name}
                </h3>
                <ul className="mt-2 grid grid-cols-1 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-2">
                  {specs.map((spec) => (
                    <li
                      key={spec.specId}
                      data-testid="spec-row"
                      data-spec-id={spec.specId}
                      data-class-id={spec.classId}
                      className="flex items-baseline justify-between gap-3 bg-surface px-3 py-2"
                    >
                      <span className="text-sm">{specDisplayName(spec.specId)}</span>
                      <span className="font-mono text-xs text-fg-muted">{spec.specId}</span>
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      </section>

      <footer className="mt-12 border-t border-line pt-6 text-sm text-fg-muted">
        <p>
          The block editor, the validator and the rotation wizard are all here, and everything runs
          on this device without an account. The one thing that leaves your machine is the
          wizard&rsquo;s optional &ldquo;import from character&rdquo; step: it looks a character up
          through Blizzard&rsquo;s public API to pre-fill level, class and spec. That lookup never
          signs in to your Blizzard account, and nothing here touches gse.tools.
        </p>
      </footer>
    </main>
  );
}
