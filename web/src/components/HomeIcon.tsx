/** The home page's small line icons, drawn here: no third-party art. */
const PATHS = {
  damage: "M14 4h6v6L9 21l-3-3L17 7M5 14l5 5M3 21l3-3",
  healing: "M9 3h6v6h6v6h-6v6H9v-6H3V9h6z",
  blows: "M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8",
  deaths: "M5 11a7 7 0 1 1 14 0c0 2.5-1.5 3.5-2 4v4H7v-4c-.5-.5-2-1.5-2-4zM9 11h.01M15 11h.01M11 19v-2M13 19v-2",
  killer: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6",
  record: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  invite: "M3 6h18v12H3zM3 7l9 7 9-7",
  companion: "M3 4h18v12H3zM8 21h8M12 16v5",
  log: "M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7",
  play: "M7 4l13 8-13 8z",
  summary: "M12 3v12M7 8l5-5 5 5M4 15v6h16v-6",
  lock: "M6 11h12v10H6zM9 11V7a3 3 0 0 1 6 0v4",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-5",
} as const;

export type HomeIconName = keyof typeof PATHS;

/** Decoration beside words that say the same: hidden from a screen reader. */
export function HomeIcon({ name }: { name: HomeIconName }) {
  return (
    <svg
      className="home-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
