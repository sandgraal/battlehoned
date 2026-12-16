/** SimulationCraft option lines under a synced profile (M28-05). The profile is never changed. */

export interface SimOptions {
  fight: string;
  seconds: string;
  targets: string;
  weights: boolean;
  html: boolean;
}

/** A whole number within bounds, or null: nothing else is written into the file. */
function whole(v: string, min: number, max: number): number | null {
  const n = Number(v);
  return v.trim() !== "" && Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export function withOptions(profile: string, o: SimOptions): string {
  const seconds = whole(o.seconds, 20, 900);
  const targets = whole(o.targets, 1, 20);
  const lines = [
    /^[A-Za-z]+$/.test(o.fight) ? `fight_style=${o.fight}` : null,
    seconds !== null ? `max_time=${seconds}` : null,
    targets !== null ? `desired_targets=${targets}` : null,
    o.weights ? "calculate_scale_factors=1" : null,
    o.html ? "html=report.html" : null,
  ].filter((l): l is string => l !== null);
  return lines.length ? `${profile}\n\n${lines.join("\n")}` : profile;
}
