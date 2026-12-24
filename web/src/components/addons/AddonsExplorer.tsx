"use client";

import { useState } from "react";

import { EmptyArt } from "@/components/Art";
import { ApplyOnMyPc } from "@/components/ApplyOnMyPc";
import { usePlanSetup } from "@/components/PlanSetup";
import { ShellText } from "@/components/shell/ShellSwitch";
import { PlanStateNote } from "@/components/ui/PlanStateNote";
import { SyncSteps } from "@/components/ui/SyncSteps";
import { ViewTabs } from "@/components/ui/Tabs";
import type { AddonRow, FlavorView } from "@/lib/addons";
import { updatesFolder, type PlanRecord } from "@/lib/planstate";
import { NOT_SENT_YET } from "@/lib/syncwords";

import { planKey, updateAllPlan, updatePlan } from "./actionPlans";
import { StatusChip } from "./StatusChip";
import { CommandList } from "./Commands";
import { usePlanScopeSingle } from "./PlanScope";
import { CrashesBlock, IssuesBlock, RuntimeBlock, UpdatesBlock } from "./Panels";
import styles from "./addons.module.css";

const PER_PAGE = 10;

type View = "addons" | "issues" | "updates" | "runtime" | "crashes";
type Filter = "all" | "updates" | "errors" | "problems";
type Part = "overview" | "problems" | "errors" | "commands";

const WARN_CHIPS = new Set(["error", "needs", "late", "flagged", "partial", "unchecked"]);

/** Everything the reports say about one addon, gathered from the folder's views. */
function about(view: FlavorView, row: AddonRow) {
  const issues = view.issues.groups.flatMap((g) =>
    g.items.filter((i) => i.name === row.name).map((i) => ({ group: g, item: i })),
  );
  const errors = view.runtime.groups.find((g) => g.name === row.name) ?? null;
  const usage = view.runtime.usage.find((u) => u.name === row.name) ?? null;
  const problems = issues.length + row.chips.filter((c) => WARN_CHIPS.has(c.kind)).length;
  return { issues, errors, usage, problems, available: row.update?.available === true };
}

/** One press that queues the update; with no session (or several game folders) there is no button. */
function UpdateButton({ row, label }: { row: AddonRow; label: string }) {
  const single = usePlanScopeSingle();
  const plan = row.update?.available && single ? updatePlan(row.update.raw) : null;
  return plan ? <ApplyOnMyPc key={planKey(plan)} plan={plan} label={label} testId="update-now" /> : null;
}

function Detail({ view, row, plans }: { view: FlavorView; row: AddonRow; plans: PlanRecord[] }) {
  const [part, setPart] = useState<Part>("overview");
  const single = usePlanScopeSingle();
  const setup = usePlanSetup();
  const a = about(view, row);
  const latest = row.update?.latest ?? null;
  const last = row.update ? plans.find((p) => updatesFolder(p, row.update?.raw ?? [])) : undefined;
  return (
    <div data-testid="addon-detail" data-addon={row.name}>
      <h3 className={styles.detailName}>{row.name}</h3>
      {row.title ? <p className="small muted">{row.title}</p> : null}
      <p className={styles.links} data-testid="source-links">
        {row.links.map((l) => (
          <a key={l.url} href={l.url} data-site={l.site} rel="noopener noreferrer nofollow" target="_blank">
            {l.label} ↗
          </a>
        ))}
      </p>
      {a.available && latest ? (
        <div className={styles.updateBox} data-testid="detail-update">
          <p>
            <strong>{latest.name}</strong> is out; you have {row.update?.installed || "no version"}.
          </p>
          <UpdateButton row={row} label={`Update to ${latest.name}`} />
          {setup.kind === "on" && !single ? (
            <p className="small muted">
              More than one game folder is synced and a button cannot say which one, so use the command under Commands.
            </p>
          ) : null}
          {part !== "commands" && (setup.kind !== "on" || !single) ? <CommandList actions={(row.update?.actions ?? []).slice(0, 1)} /> : null}
        </div>
      ) : null}
      <PlanStateNote plan={last} />
      <ViewTabs
        testId="detail-tabs"
        label={`About ${row.name}`}
        value={part}
        onChange={setPart}
        tabs={[
          { key: "overview", label: "Overview" },
          { key: "problems", label: "Problems", count: a.problems },
          { key: "errors", label: "Errors", count: a.errors?.count ?? 0 },
          { key: "commands", label: "Commands" },
        ]}
      />
      {part === "overview" ? (
        <dl className="facts" data-testid="detail-overview">
          <dt>Version</dt>
          <dd className="mono">{row.version ?? "—"}</dd>
          <dt>Source</dt>
          <dd>{row.source || "Not recorded"}</dd>
          <dt>Update check</dt>
          <dd>
            {row.update?.words ?? "Not checked"}
            {latest?.url ? (
              <>
                {" · "}
                <a href={latest.url} rel="noopener noreferrer nofollow" target="_blank">
                  release notes for {latest.name}
                </a>
              </>
            ) : null}
          </dd>
          <dt>Size</dt>
          <dd className="mono" title={row.sizeTitle || undefined}>
            {row.size || "—"}
          </dd>
          <dt>Last changed</dt>
          <dd className="mono" title={row.changedTitle || undefined}>
            {row.changed || "—"}
          </dd>
          <dt>Folder</dt>
          <dd className="mono small">{row.path}</dd>
          {a.usage ? (
            <>
              <dt>Memory in game</dt>
              <dd className="mono">
                {a.usage.memory} (peak {a.usage.peak}){a.usage.cpu ? ` · CPU ${a.usage.cpu}` : ""}
              </dd>
            </>
          ) : null}
        </dl>
      ) : null}
      {part === "problems" ? (
        <div data-testid="detail-problems">
          {a.problems === 0 ? <p className="muted">Nothing found for this addon.</p> : null}
          <ul className={styles.problems}>
            {row.chips
              .filter((c) => WARN_CHIPS.has(c.kind))
              .map((c) => (
                <li key={`${c.kind}:${c.text}`}>
                  <StatusChip chip={c} /> <span className="small">{c.title}</span>
                </li>
              ))}
            {a.issues.map(({ group, item }) => (
              <li key={`${group.id}:${item.text}`}>
                <strong>{group.heading}.</strong> {item.text}
                <p className="small muted">{group.meaning}</p>
                {item.fix ? <CommandList actions={[item.fix]} /> : null}
              </li>
            ))}
          </ul>
          {row.scan ? (
            <div className={styles.flags} data-testid="scan-detail">
              <h4>{row.scan.summary}</h4>
              <ul>
                {row.scan.lines.map((line, i) => (
                  // The scan's lines may repeat word for word; their place is their key.
                  <li key={i}>{line}</li>
                ))}
              </ul>
              {row.scan.limits ? <p className={styles.flagsLimits}>{row.scan.limits}</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {part === "errors" ? (
        <div data-testid="detail-errors">
          {a.errors ? (
            <ul className={styles.errorList}>
              {a.errors.errors.map((e) => (
                <li key={`${e.where}\u0000${e.message}`}>
                  <span className={`mono ${styles.times}`}>{e.count}×</span> <span className="mono small">{e.where}</span>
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
          ) : (
            <p className="muted">
              {view.runtime.errorsError ?? view.runtime.errorsSaid ?? "No Lua errors were kept for this addon."}
            </p>
          )}
        </div>
      ) : null}
      {part === "commands" ? (
        <div data-testid="detail-commands">
          {row.actions.length ? <CommandList actions={row.actions} /> : <p className="muted">None.</p>}
        </div>
      ) : null}
    </div>
  );
}

function List({ view, plans, named }: { view: FlavorView; plans: PlanRecord[]; named: string | null }) {
  const [filter, setFilter] = useState<Filter>("all");
  const start = view.rows?.find((r) => r.name === named) ?? null;
  const [words, setWords] = useState(start?.name ?? "");
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<string | null>(start?.path ?? null);
  const [open, setOpen] = useState(start !== null);
  const single = usePlanScopeSingle();
  const rows = (view.rows ?? []).map((row) => ({ row, ...about(view, row) }));
  const passes: Record<Filter, (r: (typeof rows)[number]) => boolean> = {
    all: () => true,
    updates: (r) => r.available,
    errors: (r) => r.errors !== null,
    problems: (r) => r.problems > 0,
  };
  const needle = words.trim().toLowerCase();
  const shown = rows.filter(
    (r) => passes[filter](r) && `${r.row.name} ${r.row.title ?? ""}`.toLowerCase().includes(needle),
  );
  const pages = Math.max(1, Math.ceil(shown.length / PER_PAGE));
  const at = Math.min(page, pages - 1);
  const onPage = new Set(shown.slice(at * PER_PAGE, (at + 1) * PER_PAGE).map((r) => r.row.path));
  const selected =
    shown.find((r) => r.row.path === picked) ?? shown.find((r) => r.available && onPage.has(r.row.path)) ?? shown[at * PER_PAGE];
  const stale = rows.filter((r) => r.available).flatMap((r) => r.row.update?.raw ?? []);
  const allStale = updatePlan([...new Set(stale)]);

  return (
    <div data-testid="addons-table-block" data-flavor={view.flavor}>
      {view.tableSaid ? (
        <p className="muted" data-testid="addons-table-said">
          {view.tableSaid}
        </p>
      ) : null}
      {view.rows?.length ? (
        <>
          <div className={styles.listBar}>
            <input
              type="search"
              value={words}
              placeholder="Find an addon"
              aria-label={`Find an addon in ${view.flavor}`}
              data-testid="addon-find"
              onChange={(e) => {
                setWords(e.target.value);
                setPage(0);
              }}
            />
            <ViewTabs
              testId="addon-filter"
              label="Show"
              value={filter}
              onChange={(f) => {
                setFilter(f);
                setPage(0);
              }}
              tabs={[
                { key: "all", label: "All", count: rows.length },
                { key: "updates", label: "Updates", count: rows.filter(passes.updates).length },
                { key: "errors", label: "Errors", count: rows.filter(passes.errors).length },
                { key: "problems", label: "Problems", count: rows.filter(passes.problems).length },
              ]}
            />
            {single && allStale && stale.length > 1 ? (
              <ApplyOnMyPc key={planKey(allStale)} plan={allStale} label={`Update these ${new Set(stale).size}`} testId="update-these" />
            ) : null}
            {single ? <ApplyOnMyPc plan={updateAllPlan()} label="Update all installed by battlehoned" testId="update-all" /> : null}
          </div>
          <div className={styles.split} data-open={open ? "true" : "false"}>
            <div className={styles.listPane}>
              <ul className={styles.rows} aria-label={`Addons in ${view.flavor}`}>
                {rows.map(({ row, errors, problems }) => (
                  <li
                    key={row.path}
                    hidden={!onPage.has(row.path)}
                    className={styles.row}
                    data-testid="addon-row"
                    data-addon={row.name}
                    data-selected={selected?.row.path === row.path ? "true" : undefined}
                  >
                    <button
                      type="button"
                      className={styles.pick}
                      aria-pressed={selected?.row.path === row.path}
                      onClick={() => {
                        setPicked(row.path);
                        setOpen(true);
                      }}
                    >
                      <span className={styles.name}>{row.name}</span>
                      <span className="mono small muted" data-label="Version">
                        {row.version ?? "—"}
                      </span>
                    </button>
                    <span className={styles.chips}>
                      {row.chips.map((c) => (
                        <StatusChip key={`${c.kind}:${c.text}`} chip={c} />
                      ))}
                      {errors ? (
                        <span className={`${styles.chip} ${styles.chipError}`} data-chip="errors">
                          {errors.count} {errors.count === 1 ? "error" : "errors"}
                        </span>
                      ) : null}
                      {problems === 0 && !errors ? <span className="unseen">No problems</span> : null}
                    </span>
                    <UpdateButton row={row} label="Update" />
                    <PlanStateNote plan={row.update ? plans.find((p) => updatesFolder(p, row.update?.raw ?? [])) : undefined} />
                  </li>
                ))}
              </ul>
              {shown.length === 0 ? <p className="muted">No addon matches.</p> : null}
              {pages > 1 ? (
                <div className="pager" data-testid="addon-pager">
                  <button type="button" disabled={at === 0} onClick={() => { setPage(at - 1); }}>
                    Previous
                  </button>
                  <span className="small muted">
                    Page {at + 1} of {pages}
                  </span>
                  <button type="button" disabled={at >= pages - 1} onClick={() => { setPage(at + 1); }}>
                    Next
                  </button>
                </div>
              ) : null}
            </div>
            <div className={styles.detailPane}>
              {selected ? (
                <>
                  <button type="button" className={`button button-ghost ${styles.back}`} onClick={() => { setOpen(false); }}>
                    ← Back to the list
                  </button>
                  <Detail key={selected.row.path} view={view} row={selected.row} plans={plans} />
                </>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
      {view.scanSaid ? (
        <details className={styles.below}>
          <summary className="small muted">About the scan</summary>
          <p className="small muted" data-testid="scan-said">
            {view.scanSaid}
          </p>
        </details>
      ) : null}
    </div>
  );
}

/** The addons page's views: one at a time, for one game folder at a time. */
export function AddonsExplorer({
  flavors,
  plans,
  folder = null,
  addon = null,
}: {
  flavors: FlavorView[];
  plans: PlanRecord[];
  /** The game folder and addon a link names (`?folder=…&addon=…`). */
  folder?: string | null;
  addon?: string | null;
}) {
  const [view, setView] = useState<View>("addons");
  const [flavor, setFlavor] = useState(flavors.find((f) => f.flavor === folder)?.flavor ?? flavors[0]?.flavor ?? "");
  const total = (k: keyof FlavorView["counts"]) => flavors.find((f) => f.flavor === flavor)?.counts[k] ?? 0;
  const missing = flavors.flatMap((f) => (f.flavor === flavor ? f.missing : []));

  const folders = (children: (f: FlavorView) => React.ReactNode) =>
    flavors.map((f) => (
      <div key={f.flavor} hidden={f.flavor !== flavor} data-folder={f.flavor}>
        {children(f)}
      </div>
    ));
  const section = (id: View, key: string, title: string, intro: string, children: (f: FlavorView) => React.ReactNode) => (
    <section hidden={view !== id} className={`panel ${styles.section}`} aria-label={title} data-testid={`section-${key}`}>
      <h2>{title}</h2>
      <p className={`small muted ${styles.intro}`}>{intro}</p>
      {folders(children)}
    </section>
  );

  if (flavors.length === 0) {
    return (
      <section className="panel">
        <EmptyArt name="addons" />
        <SyncSteps scope="reports" what="anything about your addons" />
      </section>
    );
  }
  return (
    <div>
      {flavors.length > 1 ? (
        <ViewTabs
          testId="folder-tabs"
          label="Game folder"
          value={flavor}
          onChange={setFlavor}
          tabs={flavors.map((f) => ({ key: f.flavor, label: f.flavor }))}
        />
      ) : null}
      <ViewTabs
        testId="addon-views"
        label="View"
        value={view}
        onChange={setView}
        tabs={[
          { key: "addons", label: "My addons", count: total("addons") },
          { key: "issues", label: "Issues", count: total("issues") },
          { key: "updates", label: "Updates", count: total("updates") },
          { key: "runtime", label: "Errors and memory", count: total("errors") },
          { key: "crashes", label: "Crashes", count: total("crashes") },
        ]}
      />
      {section("addons", "your-addons", "Your addons", "Pick one to see where it comes from, what is wrong with it and what you can do.", (f) => (
        <>
          <p className="small muted">
            <span className={styles.flavor}>{f.flavor}</span>
            {f.clientVersion ? <span className="mono"> game version {f.clientVersion}</span> : null}
          </p>
          <List view={f} plans={plans} named={f.flavor === flavor ? addon : null} />
          <details className={styles.toolbar}>
            <summary>Commands for every addon in {f.flavor}</summary>
            <CommandList actions={f.toolbar} />
          </details>
        </>
      ))}
      {section("issues", "issues", "Issues", "What keeps an addon from loading, and saved data left behind, with what each one means.", (f) => (
        <IssuesBlock issues={f.issues} />
      ))}
      {section("updates", "updates", "Updates", "The latest GitHub release of each addon whose repository is known, compared with the version its TOC file gives. A version that differs may be newer or older.", (f) => (
        <UpdatesBlock updates={f.updates} />
      ))}
      {section("runtime", "runtime", "Errors and resource use", "What Battlehoned, the Lab's own addon, kept on your characters: the Lua errors the game's error handler saw, grouped by addon, and memory (and CPU, when the game allows it) sampled out of combat.", (f) => (
        <RuntimeBlock runtime={f.runtime} />
      ))}
      {section("crashes", "crashes", "Crashes", "The crash reports the game left in its Errors folder.", (f) => (
        <CrashesBlock crashes={f.crashes} />
      ))}
      {missing.length ? (
        <details className="panel" data-testid="not-synced">
          <summary>
            {NOT_SENT_YET} ({missing.length})
          </summary>
          <p className="small muted">Your computer has not sent these reports yet. To print one on your computer, run its command:</p>
          <ul className={styles.missing}>
            {missing.map((m) => (
              <li key={m.kind} className="mono small">
                <ShellText posix={m.command} powershell={m.powershell} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
