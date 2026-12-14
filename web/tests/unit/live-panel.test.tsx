import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { demoSummaries } from "@/lib/data";
import { liveRecapFromSummary } from "@/lib/live";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient }));

const { LiveMatches } = await import("@/components/LiveRecaps");

const initial = demoSummaries().map((m) => liveRecapFromSummary(m));

describe("the live Recent matches panel", () => {
  it.each(["demo", "signed-out"] as const)("%s: says live updates are off and connects nothing", (reason) => {
    const html = renderToStaticMarkup(<LiveMatches setup={{ kind: "off", reason }} initial={[]} />);
    expect(html).toContain('data-testid="live-off"');
    expect(html).toContain(`data-reason="${reason}"`);
    expect(html).toContain("Live updates are off");
    expect(html).toContain("No matches yet.");
    expect(html).not.toContain('data-testid="live-state"');
    expect(createClient).not.toHaveBeenCalled();
  });

  it("renders the server's recaps as the list, once each", () => {
    const html = renderToStaticMarkup(
      <LiveMatches setup={{ kind: "off", reason: "demo" }} initial={initial} />,
    );
    for (const m of demoSummaries()) {
      expect(html.split(`data-match="${m.match_id}"`)).toHaveLength(2);
      expect(html).toContain(`href="/r/${m.match_id}"`);
    }
    expect(html).not.toContain('data-testid="live-reload-note"');
  });

  it("on: starts as connecting (the subscription itself runs in the browser)", () => {
    const html = renderToStaticMarkup(
      <LiveMatches
        setup={{
          kind: "on",
          url: "https://example.supabase.co",
          publishableKey: "sb_publishable_test",
          playerId: "00000000-0000-4000-8000-00000000000a",
          accessToken: "token",
        }}
        initial={initial}
      />,
    );
    expect(html).toContain('data-state="connecting"');
    expect(html).not.toContain('data-testid="live-off"');
  });
});
