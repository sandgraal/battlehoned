"use client";

/**
 * Which game version a request is about. Shown only when the player has more
 * than one (`flavors`, from their synced install report); with one, the
 * request sends no folder and the PC uses the only one opted in.
 */
export function FlavorSelect({
  flavors,
  value,
  onChange,
  id = "request-flavor",
}: {
  flavors: readonly string[];
  value: string;
  onChange: (folder: string) => void;
  id?: string;
}) {
  if (flavors.length < 2) return null;
  return (
    <span data-testid="flavor-select">
      <label htmlFor={id}>Game version</label>{" "}
      <select id={id} value={value} onChange={(e) => { onChange(e.target.value); }}>
        <option value="">Let my PC choose</option>
        {flavors.map((f) => (
          <option key={f} value={f}>
            {f}
          </option>
        ))}
      </select>
    </span>
  );
}
