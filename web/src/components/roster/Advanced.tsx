"use client";

import { BATTLEHONED } from "@/lib/command";
import { useEffect, useRef } from "react";

import { ApplyOnMyPc } from "@/components/ApplyOnMyPc";
import { InTerminal } from "@/components/character/InTerminal";
import { LocalCommand } from "@/components/ui/LocalCommand";
import { livePlan } from "@/components/ui/PlanAction";

import styles from "./roster.module.css";

/**
 * My Characters' Advanced section: the lab-addon install, closed until asked
 * for. A link to `#lab-addon` (from a panel that needs the addon) opens it.
 */
export function Advanced() {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const show = () => {
      if (!box.current) return;
      box.current.open = true;
      box.current.scrollIntoView();
    };
    const fromHash = () => {
      if (window.location.hash === "#lab-addon") show();
    };
    // A link on this page: Next moves there with pushState, which fires no
    // hashchange, so the click itself opens the section.
    const fromClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest('a[href$="#lab-addon"]')) show();
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    document.addEventListener("click", fromClick);
    return () => {
      window.removeEventListener("hashchange", fromHash);
      document.removeEventListener("click", fromClick);
    };
  }, []);
  return (
    <details ref={box} className={`panel ${styles.advanced}`} data-testid="roster-advanced">
      <summary>Advanced</summary>
      <div id="lab-addon">
        <h2 className={styles.name}>Install the lab-addon</h2>
        <p className="muted">It records your character for the next sync. Close the game first.</p>
        <ApplyOnMyPc plan={livePlan("addon_lab", { action: "install" })} label="Install the lab-addon" />
        <InTerminal>
          <LocalCommand words={[...BATTLEHONED, "addon", "install", "lab"]} label="Install the lab-addon" />
        </InTerminal>
      </div>
    </details>
  );
}
