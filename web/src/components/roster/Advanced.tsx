"use client";

import { useEffect, useRef } from "react";

import { PlanAction } from "@/components/ui/PlanAction";

import styles from "./roster.module.css";

/**
 * My Characters' Advanced section: the lab-addon install, closed until asked
 * for. A link to `#lab-addon` (from a panel that needs the addon) opens it.
 */
export function Advanced() {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const open = () => {
      if (window.location.hash !== "#lab-addon" || !box.current) return;
      box.current.open = true;
      box.current.scrollIntoView();
    };
    open();
    window.addEventListener("hashchange", open);
    return () => {
      window.removeEventListener("hashchange", open);
    };
  }, []);
  return (
    <details ref={box} className={`panel ${styles.advanced}`} data-testid="roster-advanced">
      <summary>Advanced</summary>
      <div id="lab-addon">
        <h2 className={styles.name}>Install the lab-addon</h2>
        <p className="muted">It records your character for the next sync. Close the game first.</p>
        <PlanAction
          kind="addon_lab"
          body={{ action: "install" }}
          words={["uv", "run", "wowlab", "addon", "install", "lab"]}
          label="Install the lab-addon"
        />
      </div>
    </details>
  );
}
