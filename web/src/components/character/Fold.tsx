import type { ReactNode } from "react";

/** A part of the character page that stays closed until asked for. */
export function Fold({
  id,
  title,
  flag = null,
  single = false,
  children,
}: {
  id: string;
  title: string;
  /** Something worth seeing while it is closed. */
  flag?: string | null;
  /** It holds one panel, whose own title would only repeat this one. */
  single?: boolean;
  children: ReactNode;
}) {
  return (
    <details id={id} className={single ? "fold fold-single" : "fold"} data-testid={id}>
      <summary>
        {title}
        {flag ? <span className="fold-flag">{flag}</span> : null}
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}
