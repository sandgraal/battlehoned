import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { Workbench } from "@/components/keybinds/Workbench";
import type { Advice } from "@/lib/advice";
import { coachView } from "@/lib/keybinds";
import type { BindsCoachReport } from "@/lib/reports";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

// Constructed: a log with another character's casts, three logs looked through.
const coach = coachView({
  log: {
    warning: "none of the 3 combat logs read has casts by Sandgraal, the character judged, so the newest is read",
    caster_match: "does not match",
    character_name: "Sandgraal",
    casters: ["Other-Realm-"],
  },
} as unknown as BindsCoachReport);

function page(id: string): string {
  const advice: Advice[] = [{ id, title: "A thing", why: "Because.", fix: null, href: null }];
  return renderToStaticMarkup(
    <Workbench
      character="Sandgraal-Rizzen"
      characterSpec="1/Sandgraal-Rizzen"
      keys={null}
      bindNotes={{ beside: [], how: [] }}
      macros={null}
      check={null}
      coach={coach}
      unused={null}
      advice={advice}
      macroAdvice={{}}
      assistant={{}}
      ideas={null}
      synced={{}}
      unreadable={[]}
      sheetHref="/c/x/keybinds/sheet"
      planSetup={{ kind: "off" }}
    />,
  );
}

describe("the combat log's warning in what to fix first", () => {
  it.each(["cast-without-bind-0", "frequent-on-high-cost-0"])("shows beside advice from the log (%s)", (id) => {
    const html = page(id);
    expect(html).toContain('data-testid="advice-warning"');
    expect(html).toContain("may be about Other.");
    expect(html).toContain('data-testid="advice-how"');
    expect(html).toContain("None of the 3 combat logs read");
  });

  it("is not shown beside advice that rests on no cast", () => {
    const html = page("movement-conflicts-0");
    expect(html).not.toContain('data-testid="advice-warning"');
    expect(html).not.toContain('data-testid="advice-how"');
  });
});
