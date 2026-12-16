/* eslint-disable @next/next/no-img-element -- the site's own small pictures, one file each as made */

/*
 * The site's icons and empty-panel pictures (public/art/README.md). All are
 * decoration beside words that already say the thing, so their alt is empty.
 */

export type IconName =
  | "character" | "gear" | "talents" | "spells" | "timeline" | "simulation" | "binds"
  | "addons" | "backups" | "crew" | "search" | "live" | "practice" | "opponents"
  | "readiness" | "privacy" | "setup";

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <img className="art-icon" src={`/art/icon-${name}.webp`} alt="" width={size} height={size} decoding="async" />;
}

export type StatusKind = "good" | "warning" | "problem";

export function Status({ kind, size = 18 }: { kind: StatusKind; size?: number }) {
  return (
    <img className="art-icon art-status" src={`/art/status-${kind}.webp`} alt="" width={size} height={size} loading="lazy" decoding="async" />
  );
}

export type EmptyName = "characters" | "matches" | "timeline" | "gear" | "crew" | "addons" | "offline";

export function EmptyArt({ name }: { name: EmptyName }) {
  return <img className="art-empty" src={`/art/empty-${name}.webp`} alt="" width={160} height={160} loading="lazy" decoding="async" />;
}
