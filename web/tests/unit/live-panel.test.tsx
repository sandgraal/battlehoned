import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const createClient = vi.fn();
vi.mock("@supabase/supabase-js", () => ({ createClient }));

const { LiveRecaps } = await import("@/components/LiveRecaps");

describe("the live panel degrades cleanly", () => {
  it.each(["demo", "signed-out"] as const)("%s: says live updates are off and connects nothing", (reason) => {
    const html = renderToStaticMarkup(<LiveRecaps setup={{ kind: "off", reason }} />);
    expect(html).toContain('data-testid="live-off"');
    expect(html).toContain(`data-reason="${reason}"`);
    expect(html).toContain("Live updates are off");
    expect(html).not.toContain('data-testid="live-state"');
    expect(createClient).not.toHaveBeenCalled();
  });

  it("on: starts as connecting (the subscription itself runs in the browser)", () => {
    const html = renderToStaticMarkup(
      <LiveRecaps
        setup={{
          kind: "on",
          url: "https://example.supabase.co",
          publishableKey: "sb_publishable_test",
          playerId: "00000000-0000-4000-8000-00000000000a",
          accessToken: "token",
        }}
      />,
    );
    expect(html).toContain('data-state="connecting"');
    expect(html).not.toContain('data-testid="live-off"');
  });
});
