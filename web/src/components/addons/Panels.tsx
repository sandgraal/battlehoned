import type {
  CrashesView,
  IssuesView,
  RuntimeView,
  UpdateView,
} from "@/lib/addons";

import { CommandItem, CommandList, withUnpin } from "./Commands";
import styles from "./addons.module.css";

/** Issues: what `addons check` and `sv list` found, each with what it means. */
export function IssuesBlock({ issues }: { issues: IssuesView }) {
  const clear = !issues.groups.length && !issues.errors.length;
  return (
    <div data-testid="issues">
      {issues.notes.map((n) => (
        <p key={n} className="note">
          {n}
        </p>
      ))}
      {issues.errors.map((e) => (
        <p key={e} className={styles.error}>
          {e}
        </p>
      ))}
      {issues.summary ? (
        <p className={styles.summary} data-testid="issues-summary">
          {issues.summary}
        </p>
      ) : null}
      {clear ? <p className="muted">Nothing else to fix.</p> : null}
      {issues.groups.map((g) => (
        <section
          key={g.id}
          className={styles.issue}
          data-testid={`issue-${g.id}`}
          aria-label={g.heading}
        >
          <h4 className={styles.issueHead}>
            {g.heading} <span className={styles.count}>{g.items.length}</span>
          </h4>
          <p className={styles.meaning}>
            <span className={styles.meaningTag}>What it means</span> {g.meaning}
          </p>
          <ul className={styles.issueList}>
            {g.items.map((item) => (
              <li key={`${item.name}\u0000${item.text}`}>
                <strong className={styles.issueName}>{item.name}</strong>{" "}
                {item.text}
                {item.fix ? (
                  <details className={styles.fold} data-testid="issue-fix">
                    <summary>{item.fix.label}</summary>
                    <ul className={styles.actions}>
                      <CommandItem action={item.fix} labelled={false} />
                    </ul>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
          {g.after ? <p className="small muted">{g.after}</p> : null}
          <CommandList actions={g.fixes} />
        </section>
      ))}
    </div>
  );
}

/** Update availability: what GitHub's releases said, shown and linked. */
export function UpdatesBlock({ updates }: { updates: UpdateView[] | null }) {
  if (updates === null) {
    return (
      <p className="muted">No update check was synced for this game folder.</p>
    );
  }
  if (!updates.length)
    return <p className="muted">No addon folder was asked about.</p>;
  const sorted = [...updates].sort(
    (a, b) => Number(b.available) - Number(a.available),
  );
  return (
    <ul className={styles.updates} data-testid="updates">
      {sorted.map((u) => (
        <li
          key={u.folders.join("/")}
          className={u.available ? styles.updateAvailable : undefined}
          data-testid="update-item"
          data-state={u.state}
        >
          <div className={styles.updateTop}>
            <strong>{u.folders.join(", ")}</strong>
            <span className="mono small">{u.installed || "no version"}</span>
            {u.available ? (
              <span className={`${styles.chip} ${styles.chipUpdate}`}>
                Update available
              </span>
            ) : null}
          </div>
          <p className={styles.updateWords}>
            {u.words}
            {u.latest ? (
              <>
                {": latest "}
                {u.latest.url ? (
                  <a
                    href={u.latest.url}
                    rel="noopener noreferrer nofollow"
                    target="_blank"
                  >
                    {u.latest.name}
                  </a>
                ) : (
                  u.latest.name
                )}
                {u.latest.date ? `, ${u.latest.date}` : ""}
              </>
            ) : null}
            {u.repo ? (
              <>
                {" · "}
                {u.repoUrl ? (
                  <a
                    href={u.repoUrl}
                    rel="noopener noreferrer nofollow"
                    target="_blank"
                    className="mono small"
                  >
                    {u.repo}
                  </a>
                ) : (
                  <span className="mono small">{u.repo}</span>
                )}
              </>
            ) : null}
            {u.otherSource
              ? ` · an addon app records it from ${u.otherSource}`
              : ""}
            {u.prerelease ? ` · a newer pre-release: ${u.prerelease.name}` : ""}
          </p>
          <CommandList actions={withUnpin(u.actions)} />
        </li>
      ))}
    </ul>
  );
}

/** Errors and resource use: what the lab-addon kept (M25-23). */
export function RuntimeBlock({ runtime }: { runtime: RuntimeView }) {
  return (
    <div className="grid-2" data-testid="runtime">
      <div className={styles.sub}>
        <h4>Errors by addon</h4>
        {runtime.errorsError ? (
          <p className={styles.error} data-testid="errors-missing">
            {runtime.errorsError}
          </p>
        ) : null}
        {runtime.errorsSaid ? (
          <p className="muted">{runtime.errorsSaid}</p>
        ) : null}
        <ul className={styles.errorGroups}>
          {runtime.groups.map((g) => (
            <li key={g.name} data-testid="error-group">
              <div className={styles.groupHead}>
                <strong>{g.name}</strong>
                <span className={styles.count}>{g.count}</span>
              </div>
              <ul className={styles.errorList}>
                {g.errors.map((e) => (
                  <li key={`${e.where}\u0000${e.message}`}>
                    <span className={`mono ${styles.times}`}>{e.count}×</span>{" "}
                    <span className="mono small">{e.where}</span>
                    <span className={styles.errorMessage}>{e.message}</span>
                    <span className="small muted">{e.seen}</span>
                    {e.stack ? (
                      <details className={styles.fold}>
                        <summary>Stack</summary>
                        <pre className={styles.stack}>{e.stack}</pre>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        {runtime.handlerNotes.map((n) => (
          <p key={n} className="small muted">
            {n}
          </p>
        ))}
      </div>
      <div className={styles.sub}>
        <h4>Heaviest addons</h4>
        {runtime.usageError ? (
          <p className={styles.error} data-testid="usage-missing">
            {runtime.usageError}
          </p>
        ) : (
          <p className="small muted" data-testid="usage-said">
            {runtime.usageSaid}
          </p>
        )}
        <ul className={styles.usage}>
          {runtime.usage.map((u) => (
            <li key={u.name} data-testid="usage-row">
              <div className={styles.usageTop}>
                <strong>{u.name}</strong>
                <span className="mono small">
                  {u.memory} <span className="muted">(peak {u.peak})</span>
                  {u.cpu ? <span className="muted"> · CPU {u.cpu}</span> : null}
                </span>
              </div>
              <div
                className="bar"
                role="img"
                aria-label={`${u.memory} of memory`}
              >
                <span style={{ width: `${Math.round(u.share * 100)}%` }} />
              </div>
            </li>
          ))}
        </ul>
        <p className="small muted">{runtime.caveat}</p>
      </div>
    </div>
  );
}

export function CrashesBlock({ crashes }: { crashes: CrashesView }) {
  return (
    <div data-testid="crashes">
      {crashes.said ? (
        <p className={crashes.error ? styles.error : "muted small"}>
          {crashes.said}
        </p>
      ) : null}
      {crashes.items.length ? (
        <ul className={styles.crashes}>
          {crashes.items.map((c) => (
            <li key={c.file} data-testid="crash-item">
              <strong className="mono">{c.when}</strong> <span>{c.what}</span>
              <span className={`mono small muted ${styles.crashFile}`}>
                {c.file}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {crashes.more.map((m) => (
        <p key={m} className="small muted">
          {m}
        </p>
      ))}
    </div>
  );
}
