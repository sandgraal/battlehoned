import { answerWords, type Answer } from "@/lib/keyspells";

/** Whether your interrupts and defensives are bound and within reach. */
export function Answers({ list }: { list: Answer[] }) {
  if (!list.length) return null;
  const fix = list.filter((a) => a.state !== "ok");
  return (
    <section id="answers" className="panel" aria-labelledby="answers-title" data-testid="answers">
      <h2 id="answers-title">Interrupts and defensives</h2>
      {fix.length ? (
        <p>
          <strong>{fix.length}</strong> of {list.length} have no key or a key that is hard to reach.
        </p>
      ) : (
        <p>All {list.length} are on keys within reach.</p>
      )}
      <ul>
        {list.map((a) => (
          <li key={a.name} data-testid={`answer-${a.state}`}>
            {a.state === "ok" ? a.name : <strong>{a.name}</strong>}{" "}
            <span className="muted small">
              {a.kind}, {answerWords(a)}
            </span>
          </li>
        ))}
      </ul>
      <p className="small muted">
        Which spells count is this site&apos;s own list, matched by name against your spellbook; pet abilities are not
        in it. Reach is scored with the coach&apos;s key table. A key on a macro counts, though a macro with conditions
        may not cast the spell every time.
      </p>
    </section>
  );
}
