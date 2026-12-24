/** One wording per meaning, as the pages show it (M31-24). Constructed inputs. */

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ReportPanel } from "@/components/character/ReportPanel";
import { Workbench } from "@/components/keybinds/Workbench";
import { OpponentBook } from "@/components/opponents/OpponentBook";
import { Card } from "@/components/roster/Roster";
import { Panel } from "@/components/ui/Panel";
import { SyncSteps } from "@/components/ui/SyncSteps";
import { sentAt } from "@/components/ui/SyncedAt";
import { FIX_FIRST } from "@/lib/advice";
import type { SyncedCard } from "@/lib/roster";
import { NOT_SENT_YET, TABLES_WHAT, UNREADABLE } from "@/lib/syncwords";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const AT = "2026-12-20T10:00:00Z";

const panel = (synced: string | null | undefined) =>
  text(
    renderToStaticMarkup(
      <Panel title="A panel" synced={synced}>
        x
      </Panel>,
    ),
  );

describe("the time of a report", () => {
  it("says not sent only when nothing arrived", () => {
    expect(panel(sentAt(null, false))).toContain(NOT_SENT_YET);
    expect(panel(sentAt(AT, true))).toContain("Last sent");
    expect(panel(sentAt(null, true))).not.toMatch(/Last sent|Not sent/);
  });

  it("is shown for a report that was sent and cannot be read", () => {
    const html = text(
      renderToStaticMarkup(
        <OpponentBook {...({ kind: "ok", book: [], pvp: null, synced_at: AT, unreadable: true, more: false, demo: false } as unknown as Parameters<typeof OpponentBook>[0])} />,
      ),
    );
    expect(html).toContain("Last sent");
    expect(html).not.toContain(NOT_SENT_YET);
    expect(html).toContain(UNREADABLE);
  });
});

describe("the shared sentences, as a page shows them", () => {
  it("unreadable, on a report panel and a character card", () => {
    expect(text(renderToStaticMarkup(<ReportPanel id="x" title="X" kind="char gear" synced={AT} unreadable />))).toContain(UNREADABLE);
    const card = { id: "a", name: "Made-up", gains: null, unreadable: true, syncedAt: null } as unknown as SyncedCard;
    const html = text(renderToStaticMarkup(<Card card={card} />));
    expect(html).toContain(UNREADABLE);
    expect(html).not.toContain(NOT_SENT_YET);
  });

  it("the game's data, above the command for it", () => {
    const html = text(renderToStaticMarkup(<SyncSteps scope="reports" what="it" tables />));
    expect(html).toContain(TABLES_WHAT);
    expect(TABLES_WHAT).toBe(
      "This needs the game's data. Run this once; from then on an up-to-date app keeps it current by itself, with the game closed. It comes from wago.tools; no personal data is sent.",
    );
  });

  it("the heading of the keys list", () => {
    const html = renderToStaticMarkup(
      <Workbench
        {...({
          character: "Made-up",
          characterSpec: "1/Made-up",
          keys: null,
          bindNotes: { beside: [], how: [] },
          macros: null,
          coach: null,
          advice: [],
          macroAdvice: [],
          ideas: [],
          synced: {},
          unreadable: [],
        } as unknown as Parameters<typeof Workbench>[0])}
      />,
    );
    expect(html).toContain(`<h2 id="advice-title">${FIX_FIRST}</h2>`);
  });
});
