"use client";

import { STEP_FUNCTIONS } from "@gse/core/schema";

/**
 * The four GSE step functions (`docs/GSE_FORMAT.md` §2.3). "Priority" is
 * statistical weighting compiled out of combat, not decision logic: GSE cannot
 * read combat state, so nothing here implies a reaction to buffs, cooldowns,
 * resources or health (AGENTS.md, "No combat-state claims").
 */
const STEP_FUNCTION_HELP: Record<string, string> = {
  Sequential: "Runs the blocks in order, one per click.",
  Priority:
    "Weights earlier blocks more heavily; the weighting is fixed when the macro is compiled out of combat.",
  ReversePriority: "Like Priority, but weighted toward the later blocks.",
  Random: "Shuffles the blocks without replacement each pass.",
};

export interface StepFunctionSelectProps {
  id: string;
  label: string;
  value: string | undefined;
  /** Text shown when no step function is set. */
  placeholder?: string;
  onChange(value: string | undefined): void;
}

export function StepFunctionSelect({
  id,
  label,
  value,
  placeholder = "Default",
  onChange,
}: StepFunctionSelectProps) {
  const known = value !== undefined && (STEP_FUNCTIONS as readonly string[]).includes(value);
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-fg-muted">
        {label}
      </label>
      <select
        id={id}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value === "" ? undefined : event.target.value)}
        className="rounded-md border border-line bg-background px-2 py-1 text-sm text-fg"
      >
        <option value="">{placeholder}</option>
        {STEP_FUNCTIONS.map((fn) => (
          <option key={fn} value={fn}>
            {fn}
          </option>
        ))}
        {/* An imported, unknown step function stays selectable so it round-trips. */}
        {value !== undefined && !known ? <option value={value}>{value} (unknown)</option> : null}
      </select>
      {value !== undefined && known ? (
        <p className="text-xs text-fg-muted">{STEP_FUNCTION_HELP[value]}</p>
      ) : null}
    </div>
  );
}
