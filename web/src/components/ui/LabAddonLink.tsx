import Link from "next/link";

/** Where My Characters keeps the install: its Advanced section. */
export const LAB_ADDON_HREF = "/characters#lab-addon";

/** Said where a panel needs the lab-addon and has nothing from it. */
export function LabAddonLink() {
  return (
    <p className="small" data-testid="lab-addon-link">
      This needs the lab-addon in your game. <Link href={LAB_ADDON_HREF}>How to install it</Link>
    </p>
  );
}
