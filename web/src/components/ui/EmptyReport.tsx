import { LocalCommand } from "./LocalCommand";

/** A report the player has not synced (or that could not be read): what to run. */
export function EmptyReport({
  words,
  label,
  unreadable = false,
}: {
  words: readonly string[];
  label: string;
  unreadable?: boolean;
}) {
  return (
    <div className="empty-report" data-testid="empty-report">
      <p>
        {unreadable
          ? "This report was synced but could not be read. Update wowlab on your computer and sync again. To see it there now:"
          : "Not synced yet. On your computer:"}
      </p>
      <LocalCommand words={words} label={label} />
    </div>
  );
}
