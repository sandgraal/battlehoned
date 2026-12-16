"use client";

import { useState } from "react";

import { CopyButton } from "@/components/character/CopyButton";
import { copySafe, visibleLines } from "@/lib/safetext";
import { withOptions, type SimOptions } from "@/lib/simoptions";

const FIGHTS = [
  { id: "", label: "Leave as the simulator has it" },
  { id: "Patchwerk", label: "Stand and hit (Patchwerk)" },
  { id: "LightMovement", label: "Some movement" },
  { id: "HeavyMovement", label: "Much movement" },
];

/** SimulationCraft options added under the profile, to copy or download as a file. */
export function SimcOptions({ profile }: { profile: string }) {
  const [options, setOptions] = useState<SimOptions>({ fight: "", seconds: "", targets: "", weights: false, html: false });
  const text = withOptions(profile, options);
  const set = (next: Partial<SimOptions>) => {
    setOptions({ ...options, ...next });
  };

  function download() {
    const url = URL.createObjectURL(new Blob([`${text}\n`], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "character.simc";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="panel sim-options" aria-labelledby="opt-title">
      <h2 id="opt-title">Set up the fight (optional)</h2>
      <p className="small muted">
        These are standard SimulationCraft options, added at the end of your profile. simc-forever may not support every
        one.
      </p>
      <div className="sim-fields">
        <label>
          Fight
          <select value={options.fight} data-testid="sim-fight" onChange={(e) => { set({ fight: e.target.value }); }}>
            {FIGHTS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Fight length, seconds
          <input type="number" min={20} max={900} value={options.seconds} onChange={(e) => { set({ seconds: e.target.value }); }} />
        </label>
        <label>
          Enemies
          <input type="number" min={1} max={20} value={options.targets} onChange={(e) => { set({ targets: e.target.value }); }} />
        </label>
        <label className="sim-tick">
          <input type="checkbox" checked={options.weights} data-testid="sim-weights" onChange={(e) => { set({ weights: e.target.checked }); }} />
          Stat weights (which stat is worth most; slower)
        </label>
        <label className="sim-tick">
          <input type="checkbox" checked={options.html} onChange={(e) => { set({ html: e.target.checked }); }} />
          Write an HTML report
        </label>
      </div>
      {text !== profile ? (
        <pre className="simc-text" tabIndex={0} data-testid="sim-added">
          {visibleLines(text.slice(profile.length).trim())}
        </pre>
      ) : null}
      <div className="share-row">
        <CopyButton text={text} label="Copy with these options" testId="sim-options-copy" allowNewlines />
        <button
          type="button"
          className="button button-ghost"
          data-testid="sim-download"
          disabled={!copySafe(text, { allowNewlines: true })}
          onClick={download}
        >
          Download .simc file
        </button>
      </div>
    </section>
  );
}
