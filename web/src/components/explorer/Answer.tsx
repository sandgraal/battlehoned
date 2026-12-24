import { CopyButton } from "@/components/character/CopyButton";
import { ResultText } from "@/components/requests/RequestState";
import { InTerminal } from "@/components/ui/InTerminal";
import { LocalTime } from "@/components/ui/LocalTime";
import type { ExplainAnswer } from "@/lib/explainanswer";
import { formatBytes } from "@/lib/practice";
import { visible } from "@/lib/safetext";

/** An `explain` answer as a page: what, who, how big, how old, and whether it may be edited. */
export function Answer({ answer, result }: { answer: ExplainAnswer; result: Record<string, unknown> }) {
  return (
    <div data-testid="explain-answer">
      <h3 className="sub-title" style={{ overflowWrap: "anywhere" }}>{answer.path}</h3>
      {answer.absent ? (
        <p>Nothing is at this path.</p>
      ) : (
        <dl data-testid="explain-facts">
          <dt>What it is</dt>
          <dd>{answer.what ?? "battlehoned has no description of this path."}</dd>
          {answer.writtenBy ? (
            <>
              <dt>Who writes it</dt>
              <dd>{answer.writtenBy}</dd>
            </>
          ) : null}
          {answer.kind === "folder" ? (
            <>
              <dt>Size</dt>
              <dd>A folder</dd>
            </>
          ) : answer.size !== null ? (
            <>
              <dt>Size</dt>
              <dd>{formatBytes(answer.size)}</dd>
            </>
          ) : null}
          {answer.changed ? (
            <>
              <dt>Last changed</dt>
              <dd>
                <LocalTime iso={answer.changed} />
              </dd>
            </>
          ) : null}
          <dt>May battlehoned edit it?</dt>
          <dd>{answer.may}</dd>
          {answer.backup ? (
            <>
              <dt>In your backups</dt>
              <dd>
                Yes
                {answer.backup.created ? (
                  <>
                    , the newest from <LocalTime iso={answer.backup.created} />
                  </>
                ) : null}
                {answer.backup.differs ? ". It has changed since." : "."}
              </dd>
            </>
          ) : null}
        </dl>
      )}
      {answer.candidates.length ? (
        <>
          <p>Did you mean one of these?</p>
          <ul>
            {answer.candidates.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </>
      ) : null}
      {!answer.absent && answer.commands.length ? (
        <InTerminal>
          <ul>
            {answer.commands.map((c, i) => (
              <li key={i}>
                {c.does ? <span className="small muted">{c.does}: </span> : null}
                <code className="mono" style={{ overflowWrap: "anywhere" }}>
                  {visible(c.command)}
                </code>{" "}
                <CopyButton text={c.command} refused={c.refused} />
              </li>
            ))}
          </ul>
        </InTerminal>
      ) : null}
      <details className="explain">
        <summary>Everything your computer answered</summary>
        <ResultText result={result} />
      </details>
    </div>
  );
}
