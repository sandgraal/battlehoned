import type { ShareCard } from "@/lib/sharecard";
import type { MatchResult } from "@/lib/types";

/**
 * The share card's element tree, for `next/og` (Satori): inline styles only,
 * and every element with more than one child is a flex box. It renders a
 * `ShareCard` and nothing else, so it has no opponent name to draw.
 */

export const CARD_SIZE = { width: 1200, height: 630 } as const;

const COLORS = {
  bg: "#0d1015",
  panel: "#151a22",
  line: "#222a35",
  text: "#e7eaee",
  muted: "#9aa4b1",
  gold: "#f4c15d",
  provisional: "#e9c67b",
} as const;

const RESULT_COLORS: Record<MatchResult, string> = {
  win: "#4ade80",
  loss: "#ff8c73",
  draw: "#b8b8b8",
  unknown: "#b8b8b8",
};

export function ShareCardImage({ card }: { card: ShareCard }) {
  const provisional = card.status === "provisional";
  const accent = RESULT_COLORS[card.result];
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "56px 64px",
        background: COLORS.bg,
        color: COLORS.text,
        borderTop: `12px solid ${accent}`,
        fontSize: 32,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", color: COLORS.gold, fontSize: 30 }}>{card.siteName}</div>
        {card.statusLabel ? (
          <div
            data-status={card.status}
            style={{
              display: "flex",
              padding: "6px 18px",
              borderRadius: 999,
              fontSize: 26,
              color: provisional ? COLORS.provisional : COLORS.muted,
              border: `2px solid ${provisional ? COLORS.provisional : COLORS.line}`,
            }}
          >
            {card.statusLabel}
          </div>
        ) : null}
      </div>

      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", fontSize: 92, color: accent, lineHeight: 1.05 }}>
          {card.headline}
        </div>
        <div style={{ display: "flex", fontSize: 48, marginTop: 8 }}>
          {[card.map, card.bracket].filter((p): p is string => p !== null).join(" · ")}
        </div>
        <div style={{ display: "flex", fontSize: 32, marginTop: 10, color: COLORS.muted }}>
          {card.name ?? "An unclaimed character"}
        </div>
      </div>

      <div style={{ display: "flex", gap: 20 }}>
        {card.figures.map((f) => (
          <div
            key={f.label}
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              padding: "18px 22px",
              background: COLORS.panel,
              border: `1px solid ${COLORS.line}`,
              borderRadius: 12,
            }}
          >
            <div style={{ display: "flex", fontSize: 24, color: COLORS.muted }}>{f.label}</div>
            <div style={{ display: "flex", fontSize: 46, marginTop: 4 }}>{f.value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The card for a recap that does not exist: no figures, no name. */
export function MissingCardImage({ siteName }: { siteName: string }) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: "64px",
        background: COLORS.bg,
        color: COLORS.text,
      }}
    >
      <div style={{ display: "flex", color: COLORS.gold, fontSize: 30 }}>{siteName}</div>
      <div style={{ display: "flex", fontSize: 64, marginTop: 16 }}>Recap not found</div>
    </div>
  );
}
