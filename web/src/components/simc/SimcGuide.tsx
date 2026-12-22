/** What a simulation gives, how to run one and what to check first (M28-05). */
export function SimcGuide({ checks }: { checks: { ok: boolean; text: string }[] }) {
  return (
    <section className="panel simc-guide" aria-labelledby="guide-title" data-testid="simc-guide">
      <h2 id="guide-title">What a simulation can tell you</h2>
      <p>
        A simulator plays your character through the same fight many times and reports the average damage each second.
        Change one thing (an item, a talent build), run it again, and compare the two numbers: that difference is what you
        would gain.
      </p>
      <ul>
        <li>
          <strong>Good for:</strong> which of two items or builds comes out ahead for damage.
        </li>
        <li>
          <strong>Not for:</strong> PvP, survival, or what you will do on a real night. Class models can be early or
          missing, so treat small differences as a tie.
        </li>
      </ul>
      <p className="small muted">battlehoned runs no simulation itself. It writes the text a simulator reads.</p>

      <div className="sim-paths">
        <section>
          <h3>Easiest: WoWSims, in your browser</h3>
          <ol>
            <li>
              <a href="#wowsims">Copy the WoWSims export</a> below, or use its link.
            </li>
            <li>On WoWSims, open the page for your class.</li>
            <li>Paste into Addon Import, check your gear appeared, and run the sim.</li>
            <li>Note the number, change one item, run again.</li>
          </ol>
          <p className="small muted">Nothing to install.</p>
        </section>
        <section>
          <h3>Advanced: simc-forever, on your computer</h3>
          <ol>
            <li>
              Build the program from{" "}
              <a href="https://github.com/simulationcraft/simc-forever" target="_blank" rel="noopener noreferrer">
                its source
              </a>
              .
            </li>
            <li>
              <a href="#simc">Copy the profile</a> below, or download it as a <code>.simc</code> file.
            </li>
            <li>
              Run <code>simc character.simc</code>.
            </li>
          </ol>
          <p className="small muted">You control the fight and can ask for stat weights.</p>
        </section>
      </div>

      {checks.length ? (
        <>
          <h3>Before you run: your profile</h3>
          <ul className="sim-checks" data-testid="sim-checks">
            {checks.map((c) => (
              <li key={c.text} className={c.ok ? "sim-ok" : "sim-warn"}>
                <span aria-hidden="true">{c.ok ? "✓" : "!"}</span> {c.text}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
