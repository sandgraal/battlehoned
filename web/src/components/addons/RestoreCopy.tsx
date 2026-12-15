"use client";

import { useState } from "react";

import { ApplyOnMyPc } from "@/components/ApplyOnMyPc";
import { usePlanSetup } from "@/components/PlanSetup";

import { usePlanScopeSingle } from "./PlanScope";
import { planKey, restoreCopyPlan } from "./actionPlans";
import styles from "./addons.module.css";

/**
 * Restore… (M27-19): the name of a copy the player kept, as `profile list`
 * prints it, and **Apply on my PC** for putting it back. Shown only to a
 * signed-in player. A name `profile apply` would not take builds no plan.
 */
export function RestoreCopy() {
  const setup = usePlanSetup();
  const single = usePlanScopeSingle();
  const [name, setName] = useState("");
  if (setup.kind !== "on" || !single) return null;
  const plan = restoreCopyPlan(name);
  return (
    <details className={styles.fold} data-testid="restore-copy">
      <summary>Restore…</summary>
      <label className="small">
        Name of the copy{" "}
        <input
          type="text"
          value={name}
          maxLength={64}
          autoComplete="off"
          spellCheck={false}
          data-testid="restore-copy-name"
          onChange={(e) => {
            setName(e.target.value.trim());
          }}
        />
      </label>
      {name !== "" && plan === null ? (
        <p className="small" role="alert" data-testid="restore-copy-bad">
          A copy&apos;s name is letters, digits, dots, dashes and underscores,
          as the list prints it.
        </p>
      ) : null}
      {plan ? (
        <ApplyOnMyPc
          key={planKey(plan)}
          plan={plan}
          label="Restore on my PC"
          testId="apply-restore-copy"
        />
      ) : null}
    </details>
  );
}
