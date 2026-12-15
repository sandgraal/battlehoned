import type { ReactNode } from "react";

import type { FlavorView } from "@/lib/addons";
import { fromIso, grouped } from "@/lib/addons";

import { ShellSwitch, ShellText } from "@/components/shell/ShellSwitch";

import { AddonsTable } from "./AddonsTable";
import {
  CrashesBlock,
  IssuesBlock,
  RuntimeBlock,
  UpdatesBlock,
} from "./Panels";
import styles from "./addons.module.css";

function FlavorHead({ view }: { view: FlavorView }) {
  return (
    <h3 className={styles.flavorHead}>
      <span className={styles.flavor}>{view.flavor}</span>
      {view.clientVersion ? (
        <span className="mono small muted">
          game version {view.clientVersion}
        </span>
      ) : null}
    </h3>
  );
}

function Section({
  id,
  title,
  intro,
  children,
}: {
  id: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-h`}
      className={`panel ${styles.section}`}
      data-testid={`section-${id}`}
    >
      <h2 id={`${id}-h`}>{title}</h2>
      {intro ? <p className={`small muted ${styles.intro}`}>{intro}</p> : null}
      {children}
    </section>
  );
}

const SECTIONS = [
  ["your-addons", "Your addons"],
  ["issues", "Issues"],
  ["updates", "Updates"],
  ["runtime", "Errors and resource use"],
  ["crashes", "Crashes"],
] as const;

/**
 * The addons page: the local `wowlab ui` Addons view, read from the reports
 * the player's own sync sent. Private to that player.
 */
export function AddonsView({
  flavors,
  syncedAt,
}: {
  flavors: FlavorView[];
  syncedAt: string | null;
}) {
  const total = (k: keyof FlavorView["counts"]) =>
    flavors.reduce((n, f) => n + f.counts[k], 0);
  const missing = flavors.filter((f) => f.missing.length);
  return (
    <div data-testid="addons-page">
      <header className="page-head">
        <p className="eyebrow">Your computer · Interface/AddOns</p>
        <h1>Addons</h1>
        <p className="lead">
          Every addon in each game folder: where it came from, whether it loads,
          what a scan of its files flagged, the errors it threw and the memory
          it used.
        </p>
        <p className="small muted">
          Only you see this page.{" "}
          {syncedAt ? (
            <>From the reports your computer last sent, {fromIso(syncedAt)}.</>
          ) : null}
        </p>
      </header>

      <dl className="tiles" data-testid="addons-tiles">
        <div className="tile">
          <dt>Addons</dt>
          <dd>{grouped(total("addons"))}</dd>
        </div>
        <div className="tile">
          <dt>Issues</dt>
          <dd>{grouped(total("issues"))}</dd>
        </div>
        <div className="tile">
          <dt>Updates</dt>
          <dd>{grouped(total("updates"))}</dd>
        </div>
        <div className="tile">
          <dt>Errors kept</dt>
          <dd>{grouped(total("errors"))}</dd>
        </div>
      </dl>

      <aside className={styles.local} data-testid="local-only">
        <strong>Changes happen on your computer.</strong> This site never writes
        to your game folder. Each change below comes as the exact command to
        copy into a terminal there; it shows its plan first, needs the game
        closed, takes a snapshot, and <code>wowlab undo</code> reverses it. Pick
        the shell you paste into: the commands are quoted for it.
        <ShellSwitch />
      </aside>

      <nav aria-label="On this page" className={styles.jump}>
        {SECTIONS.map(([id, label]) => (
          <a key={id} href={`#${id}`}>
            {label}
          </a>
        ))}
      </nav>

      {flavors.length === 0 ? (
        <section className="panel">
          <p>No addons reports were synced yet.</p>
        </section>
      ) : null}

      <Section
        id="your-addons"
        title="Your addons"
        intro="One table per game folder. Hover a chip for what it means."
      >
        {flavors.map((f) => (
          <div key={f.flavor} className={styles.flavorBlock}>
            <FlavorHead view={f} />
            <AddonsTable view={f} />
          </div>
        ))}
      </Section>

      <Section
        id="issues"
        title="Issues"
        intro="What keeps an addon from loading, and saved data left behind, with what each one means."
      >
        {flavors.map((f) => (
          <div key={f.flavor} className={styles.flavorBlock}>
            <FlavorHead view={f} />
            <IssuesBlock issues={f.issues} />
          </div>
        ))}
      </Section>

      <Section
        id="updates"
        title="Updates"
        intro="The latest GitHub release of each addon whose repository is known, compared with the version its TOC file gives. A version that differs may be newer or older."
      >
        {flavors.map((f) => (
          <div key={f.flavor} className={styles.flavorBlock}>
            <FlavorHead view={f} />
            <UpdatesBlock updates={f.updates} />
          </div>
        ))}
      </Section>

      <Section
        id="runtime"
        title="Errors and resource use"
        intro="What WowLab, the Lab's own addon, kept on your characters: the Lua errors the game's error handler saw, grouped by addon, and memory (and CPU, when the game allows it) sampled out of combat."
      >
        {flavors.map((f) => (
          <div key={f.flavor} className={styles.flavorBlock}>
            <FlavorHead view={f} />
            <RuntimeBlock runtime={f.runtime} />
          </div>
        ))}
      </Section>

      <Section
        id="crashes"
        title="Crashes"
        intro="The crash reports the game left in its Errors folder."
      >
        {flavors.map((f) => (
          <div key={f.flavor} className={styles.flavorBlock}>
            <FlavorHead view={f} />
            <CrashesBlock crashes={f.crashes} />
          </div>
        ))}
      </Section>

      {missing.length ? (
        <section className="panel" data-testid="not-synced">
          <h2>Not synced yet</h2>
          <p className="small muted">
            These reports did not come up with the last sync. Locally, each
            command prints one:
          </p>
          <ul className={styles.missing}>
            {missing.flatMap((f) =>
              f.missing.map((m) => (
                <li key={`${f.flavor}:${m.kind}`} className="mono small">
                  <ShellText posix={m.command} powershell={m.powershell} />
                </li>
              )),
            )}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
