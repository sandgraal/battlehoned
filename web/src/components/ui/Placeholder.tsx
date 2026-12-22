import { BATTLEHONED } from "@/lib/command";
import { LocalCommand } from "./LocalCommand";

/** A page the site does not have yet: what it will show and how to see it now. */
export function Placeholder({ title, what, words }: { title: string; what: string; words: readonly string[] }) {
  return (
    <div data-testid="placeholder">
      <h1>{title}</h1>
      <p>{what}</p>
      <p className="muted">This page is not on the site yet. Until it is, on your computer:</p>
      <LocalCommand words={[...BATTLEHONED, ...words]} label={title} />
    </div>
  );
}
