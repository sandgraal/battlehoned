"use client";

import { ApplyOnMyPc } from "@/components/ApplyOnMyPc";
import { InTerminal } from "@/components/ui/InTerminal";
import { isLivePlanKind, type Plan, type PlanSetup } from "@/lib/plans";

import { LocalCommand } from "./LocalCommand";

/** The plan the site can queue for this kind and body, or null. */
export function livePlan(kind: string, body: object | null): Plan | null {
  return body !== null && isLivePlanKind(kind) ? ({ kind, body } as Plan) : null;
}

/**
 * One change the player can make: **Apply on my PC** when the site can queue
 * this kind of plan and the player is signed in, and always the command that
 * does it on their computer. A kind that is not live yet shows the command
 * alone.
 */
export function PlanAction({
  kind,
  body,
  words,
  label,
  setup,
  inTerminal = false,
  switcher = true,
}: {
  kind: string;
  /** The plan's body as `syncplan` types it, or null when it cannot be carried. */
  body: object | null;
  /** The local command, as words. */
  words: readonly string[];
  label: string;
  setup?: PlanSetup;
  /** Keep the command in a closed "In a terminal" block. */
  inTerminal?: boolean;
  /** False where the page has its operating-system switch elsewhere. */
  switcher?: boolean;
}) {
  const plan = livePlan(kind, body);
  const command = <LocalCommand words={words} label={label} switcher={switcher} />;
  return (
    <div className="plan-action" data-testid="plan-action">
      <ApplyOnMyPc setup={setup} plan={plan} label={label} />
      {inTerminal ? <InTerminal>{command}</InTerminal> : command}
    </div>
  );
}
