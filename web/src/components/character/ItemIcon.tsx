import type { Quality } from "@/lib/character";

/**
 * A Wowhead icon (wow.zamimg.com, the one image host the CSP allows) in a
 * quality-coloured frame, or a plain frame when there is no icon. The
 * address is only ever one `largeIcon` built, so nothing else is loaded.
 */
export function ItemIcon({
  icon,
  quality = "unknown",
  size = 44,
  label,
  empty = false,
  children,
}: {
  icon: string | null;
  quality?: Quality;
  size?: number;
  label?: string;
  empty?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <span
      className={`item-icon q-border-${quality}${empty ? " item-icon-empty" : ""}`}
      style={{ width: size, height: size }}
    >
      {icon ? (
        // Plain <img>: the image optimiser would fetch the icon server-side; the
        // browser loads it from wow.zamimg.com directly, as the CSP allows.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={icon} alt={label ?? ""} width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
      ) : (
        <span className="item-icon-blank" aria-hidden="true" />
      )}
      {children}
    </span>
  );
}
