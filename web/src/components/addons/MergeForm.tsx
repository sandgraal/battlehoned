"use client";

import { BATTLEHONED } from "@/lib/command";
import { useState } from "react";

import { PlanAction } from "@/components/ui/PlanAction";
import { usePlanSetup } from "@/components/PlanSetup";

import {
  mergeKeys,
  mergePlan,
  mergeProblems,
  planKey,
  trimmedInput,
  type MergeInput,
} from "./actionPlans";
import styles from "./addons.module.css";

const EMPTY: MergeInput = {
  character: "",
  file: "",
  source: "character",
  sourceCharacter: "",
  sourceSnapshot: "",
  base: "",
  keys: "",
  replace: false,
  take: "",
};

/** The `sv merge` command of the same inputs, as words after `battlehoned`. */
export function mergeWords(i: MergeInput): string[] {
  const words = [...BATTLEHONED, "sv", "merge", `--into=${i.character}`];
  if (i.source === "character") words.push(`--from=${i.sourceCharacter}`);
  if (i.source === "snapshot") {
    words.push(`--from=${i.sourceSnapshot}`);
    if (i.base !== "") words.push(`--base=${i.base}`);
  }
  for (const k of mergeKeys(i.keys)) words.push(`--key=${k}`);
  if (i.replace) words.push("--replace");
  if (i.take !== "") words.push(`--take=${i.take}`);
  words.push("--", i.file);
  return words;
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className={`small ${styles.mergeField}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

/**
 * The expert form for `sv merge` (M27-19): builds an `sv_merge` plan and shows
 * the whole of it, with the command, before anything is queued. The merge
 * itself, its conflicts and what it removes are shown by `battlehoned sync apply`
 * (or the companion) on the player's own computer, which applies it there.
 */
export function MergeForm() {
  const setup = usePlanSetup();
  const [i, setI] = useState<MergeInput>(EMPTY);
  const [shown, setShown] = useState(false);
  const set = <K extends keyof MergeInput>(k: K, v: MergeInput[K]) => {
    setShown(false);
    setI((p) => ({ ...p, [k]: v }));
  };
  const problems = mergeProblems(i);
  const plan = mergePlan(i);
  const text = (
    k: "character" | "file" | "sourceCharacter" | "sourceSnapshot" | "base",
    label: string,
    ph: string,
  ) => (
    <Field label={label}>
      <input
        type="text"
        value={i[k]}
        placeholder={ph}
        autoComplete="off"
        spellCheck={false}
        data-testid={`merge-${k}`}
        onChange={(e) => {
          set(k, e.target.value);
        }}
      />
    </Field>
  );
  return (
    <form
      className="panel"
      data-testid="merge-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (plan) setShown(true);
      }}
    >
      {text(
        "character",
        "Merge into (realm folder/character folder)",
        "Rizzen/Sandgraal",
      )}
      {text("file", "SavedVariables file", "Details.lua")}
      <Field label="Take values from">
        <select
          value={i.source}
          data-testid="merge-source"
          onChange={(e) => {
            set("source", e.target.value as MergeInput["source"]);
          }}
        >
          <option value="character">another character</option>
          <option value="snapshot">a snapshot</option>
          <option value="keys">keys within this file</option>
        </select>
      </Field>
      {i.source === "character"
        ? text("sourceCharacter", "From character", "Rizzen/Other")
        : null}
      {i.source === "snapshot" ? (
        <>
          {text(
            "sourceSnapshot",
            "From snapshot (full id)",
            "20261214T070233.343067Z-d08d8161",
          )}
          {text("base", "Base snapshot for a three-way merge (optional)", "")}
        </>
      ) : null}
      <Field
        label={`Keys, one SRC=DST per line (at most 32)${i.source === "keys" ? "" : ", optional"}`}
      >
        <textarea
          rows={3}
          value={i.keys}
          spellCheck={false}
          data-testid="merge-keys"
          onChange={(e) => {
            set("keys", e.target.value);
          }}
        />
      </Field>
      <Field label="Replace the keys' values instead of merging them">
        <input
          type="checkbox"
          checked={i.replace}
          data-testid="merge-replace"
          onChange={(e) => {
            set("replace", e.target.checked);
          }}
        />
      </Field>
      <Field label="When both sides differ, take">
        <select
          value={i.take}
          data-testid="merge-take"
          onChange={(e) => {
            set("take", e.target.value as MergeInput["take"]);
          }}
        >
          <option value="">nothing: list the conflicts</option>
          <option value="ours">ours (the character merged into)</option>
          <option value="theirs">theirs (the source)</option>
        </select>
      </Field>
      {problems.length && (i.character || i.file) ? (
        <ul className="small" role="alert" data-testid="merge-problems">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}
      <button
        type="submit"
        className="button"
        disabled={plan === null}
        data-testid="merge-show"
      >
        Show the change
      </button>
      {shown && plan ? (
        <section aria-label="The whole change" data-testid="merge-preview">
          <h2>The whole change</h2>
          <p className="small muted">
            This is the plan exactly as it is queued. Your computer applies it
            as soon as the game is closed, without asking again: the companion
            (or <code>battlehoned sync apply</code>) lists every conflict and
            everything the merge removes, and takes a snapshot first. A merge
            with conflicts left open is refused.{" "}
            <code>battlehoned undo</code> reverses it.
          </p>
          <pre className="mono small" data-testid="merge-body">
            {JSON.stringify(plan.body, null, 2)}
          </pre>
          <PlanAction
            key={planKey(plan)}
            kind={plan.kind}
            body={plan.body}
            words={mergeWords(trimmedInput(i))}
            label="Merge settings"
            setup={setup}
          />
        </section>
      ) : null}
    </form>
  );
}
