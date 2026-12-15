"use client";

import { useState } from "react";

import { PlanAction } from "@/components/ui/PlanAction";
import { MAX_SPELL, removeGoal, setGoal, type Asked, type GoalMetric, type PracticeGoalBody } from "@/lib/practice-plans";

import styles from "./practice.module.css";

export interface KeptGoal {
  metric: string;
  spell: string | null;
  words: string;
}

function Action({ asked, label, testId }: { asked: Asked<PracticeGoalBody>; label: string; testId: string }) {
  if (!asked.ok) {
    return (
      <p className="small muted" role="status" data-testid={testId}>
        {asked.problem}
      </p>
    );
  }
  return (
    <div data-testid={testId}>
      <PlanAction kind="practice_goal" body={asked.body} words={asked.words} label={label} />
    </div>
  );
}

function SetGoal({ metrics }: { metrics: GoalMetric[] }) {
  const [name, setName] = useState(metrics[0]?.metric ?? "");
  const [target, setTarget] = useState("");
  const [spell, setSpell] = useState("");
  const metric = metrics.find((m) => m.metric === name);
  if (!metric) return null;
  const unit = metric.kind === "share" ? "percent" : metric.kind === "seconds" ? "seconds" : "number";
  return (
    <div className={styles.block}>
      <h3>Set a goal</h3>
      <div className={styles.fields}>
        <label className={styles.field}>
          Number
          <select value={name} onChange={(e) => { setName(e.target.value); }} data-testid="goal-metric">
            {metrics.map((m) => (
              <option key={m.metric} value={m.metric}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        {metric.spell !== "none" ? (
          <label className={styles.field}>
            {metric.spell === "needed" ? "Spell, buff or debuff" : "Spell (optional)"}
            <input value={spell} maxLength={MAX_SPELL} onChange={(e) => { setSpell(e.target.value); }} data-testid="goal-spell" />
          </label>
        ) : null}
        <label className={styles.field}>
          Target ({unit})
          <input
            value={target}
            inputMode="decimal"
            maxLength={20}
            onChange={(e) => { setTarget(e.target.value); }}
            data-testid="goal-target"
          />
        </label>
      </div>
      <Action asked={setGoal(metric, target, spell)} label="Set goal" testId="goal-set-action" />
    </div>
  );
}

function RemoveGoal({ goals }: { goals: KeptGoal[] }) {
  const [at, setAt] = useState(0);
  const goal = goals[at];
  if (!goal) return null;
  return (
    <div className={styles.block}>
      <h3>Remove a goal</h3>
      <div className={styles.fields}>
        <label className={styles.field}>
          Goal
          <select value={at} onChange={(e) => { setAt(Number(e.target.value)); }} data-testid="goal-remove">
            {goals.map((g, i) => (
              <option key={i} value={i}>
                {g.words}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Action asked={removeGoal(goal.metric, goal.spell)} label="Remove goal" testId="goal-remove-action" />
    </div>
  );
}

/** Set a goal on one of the practice numbers, or remove one that is kept. */
export function GoalEditor({ metrics, goals }: { metrics: GoalMetric[]; goals: KeptGoal[] }) {
  return (
    <div data-testid="goal-editor">
      <SetGoal metrics={metrics} />
      <RemoveGoal goals={goals} />
    </div>
  );
}
