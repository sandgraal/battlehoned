import { resultLabel } from "@/lib/format";
import type { MatchResult } from "@/lib/types";

export function ResultTag({ result }: { result: MatchResult }) {
  return <span className={`result result-${result}`}>{resultLabel(result)}</span>;
}
