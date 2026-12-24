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

function page(id: string | null, view = coach): string {
  const advice: Advice[] = id ? [{ id, title: "A thing", why: "Because.", fix: null, href: null }] : [];
  return renderToStaticMarkup(
    <Workbench
      character="Sandgraal-Rizzen"
      characterSpec="1/Sandgraal-Rizzen"
      keys={null}
      bindNotes={{ beside: [], how: [] }}
      macros={null}
      check={null}
      coach={view}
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

  it("says how many casts put a spell with no key here, also when none has them (M31-20)", () => {
    const once = coachView({ cast_without_bind: [{ spell_name: "Demon Skin", casts: 1 }] } as unknown as BindsCoachReport);
    const html = page(null, once);
    expect(html).toContain("Nothing to fix first.");
    expect(html).toContain("5 casts of it or more");
  });

  it("is not shown beside advice that rests on no cast", () => {
    const html = page("movement-conflicts-0");
    expect(html).not.toContain('data-testid="advice-warning"');
    expect(html).not.toContain('data-testid="advice-how"');
  });
});
