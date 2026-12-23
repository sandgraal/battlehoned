"use client";

import { useRef, useState } from "react";

import { PlanAction } from "@/components/ui/PlanAction";
import { applyWords, readProposalFile, type ProposalRead } from "@/lib/assistant";
import type { PlanSetup } from "@/lib/plans";
import { changeWords } from "@/lib/proposal";
import { visible, visibleLines } from "@/lib/safetext";

import styles from "./ProposalDrop.module.css";

/** What the page found in a dropped file: each problem, or the changes and how to apply them. */
export function ProposalResult({
  read,
  fileName,
  spec,
  setup,
}: {
  read: ProposalRead;
  fileName: string;
  spec: string | null;
  setup: PlanSetup;
}) {
  if (!read.ok) {
    return (
      <div data-testid="proposal-problems">
        <p className="warn">
          <strong>{visible(fileName)}</strong> cannot be queued. Nothing was sent.
        </p>
        <ul className="simc-left small">
          {read.problems.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div data-testid="proposal-good">
      <p>
        <strong>{visible(fileName)}</strong> for {visible(read.character)}:
      </p>
      <ul className="small" data-testid="proposal-changes">
        {read.changes.map((c, i) => (
          <li key={i}>
            {changeWords(c)}
            {c.op === "macro set" || c.op === "macro add" ? <pre className={styles.body}>{visibleLines(c.body)}</pre> : null}
          </li>
        ))}
      </ul>
      <p className="small muted">
        battlehoned checks it again on your computer. Apply on my PC applies it there as soon as the game is closed, with a
        snapshot first; the command, run in the folder that holds the file, asks before it changes anything.
      </p>
      <PlanAction
        kind="proposal"
        body={read.plan?.body ?? null}
        words={applyWords(read.changes, fileName, spec)}
        label="Apply on my PC"
        setup={setup}
      />
    </div>
  );
}

/**
 * The box for a proposal file: dropped on it, or chosen with the browser's own
 * file picker. It is read in this browser; only **Apply on my PC** sends the
 * changes anywhere.
 */
export function ProposalDrop({ spec, setup }: { spec: string | null; setup: PlanSetup }) {
  const [dropped, setDropped] = useState<{ n: number; name: string; read: ProposalRead } | null>(null);
  const [over, setOver] = useState(false);
  const latest = useRef(0);

  async function take(file: File | undefined) {
    if (!file) return;
    const n = ++latest.current;
    const read = await readProposalFile(file, spec);
    // A slower, earlier file never replaces a later one.
    if (n === latest.current) setDropped({ n, name: file.name, read });
  }

  return (
    <div className={styles.wrap}>
      <h3>Drop a proposal file</h3>
      <div
        className={over ? `${styles.zone} ${styles.over}` : styles.zone}
        data-testid="proposal-drop"
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => {
          setOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void take(e.dataTransfer.files[0]);
        }}
      >
        <label className="small">
          Drop the .toml file here, or choose it:{" "}
          <input
            type="file"
            accept=".toml"
            data-testid="proposal-file"
            onChange={(e) => {
              void take(e.target.files?.[0]);
              // The same file, edited, can be chosen again.
              e.target.value = "";
            }}
          />
        </label>
      </div>
      <div role="status" aria-live="polite">
        {dropped ? <ProposalResult key={dropped.n} read={dropped.read} fileName={dropped.name} spec={spec} setup={setup} /> : null}
      </div>
    </div>
  );
}
