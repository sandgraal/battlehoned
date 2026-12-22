import { describe, expect, it } from "vitest";

import constructed from "../../fixtures/keybinds/constructed/char-binds.json";
import real from "../../fixtures/reports/char-binds.json";
import { FAILING_FROM, TURN_ON, intentLine, intentView } from "@/lib/intent";
import { readReport } from "@/lib/reports";

// M25-34: the four things a key's cast-intent line can be. The constructed
// fixture is labelled so (L8): the real capture has no intent record yet (the
// owner's in-game run is owed), so `real` is the "never on" report.

describe("the line for one spell", () => {
  it("failing: a percentage, the counts and the client's reason", () => {
    expect(intentLine({ presses: 40, failures: 12, reason: "Out of range" })).toEqual({
      state: "failing",
      text: "Fails 30% of the time (12 of 40): Out of range",
    });
  });

  it("few: the count and no percentage below the minimum", () => {
    const line = intentLine({ presses: 6, failures: 2, reason: "Spell is not ready yet" });
    expect(line.state).toBe("few");
    expect(line.text).toBe("2 of 6 presses failed so far (too few to give a percentage): Spell is not ready yet");
    expect(line.text).not.toContain("%");
    expect(intentLine({ presses: 19, failures: 19, reason: null }).state).toBe("few");
    expect(intentLine({ presses: 20, failures: 1, reason: null }).state).toBe("failing");
    expect(intentLine({ presses: 25, failures: 1, reason: null }).state).toBe("fine");
  });

  it("fine: under the failing share", () => {
    expect(intentLine({ presses: 60, failures: 1, reason: "Out of range" })).toEqual({
      state: "fine",
      text: "Rarely fails (1 of 60): Out of range",
    });
    expect(intentLine({ presses: 25, failures: 0, reason: null }).text).toBe("Never failed in 25 presses");
    expect(FAILING_FROM).toBe(0.05);
    expect(intentLine({ presses: 40, failures: 2, reason: null }).state).toBe("failing");
  });

  it("shows a reason's control and format characters as codes", () => {
    expect(intentLine({ presses: 40, failures: 20, reason: "a\u202eb" }).text).toContain("a⟨U+202E⟩b");
  });

  it("takes a different minimum from the report", () => {
    expect(intentLine({ presses: 10, failures: 5, reason: null }, 10).state).toBe("failing");
  });
});

describe("the view of a char binds report", () => {
  const body = (r: { body: unknown }) => {
    const read = readReport("char binds", r.body);
    if (!read) throw new Error("the fixture must have the kind's shape");
    return read;
  };

  it("off: the switch was never on, and the one line says how to turn it on", () => {
    const view = intentView(body(real));
    expect(view).toEqual({ state: "off", say: TURN_ON, byKey: {}, scope: "" });
    expect(TURN_ON).toContain("/wowlab intent on");
  });

  it("an older report with no intent reads as off, and renders", () => {
    const older: Record<string, unknown> = { ...real.body };
    delete older.intent;
    const read = readReport("char binds", older);
    expect(read).not.toBeNull();
    expect(intentView(read)?.state).toBe("off");
  });

  it("on: each key whose spell was counted gets its state", () => {
    const view = intentView(body(constructed));
    expect(view?.state).toBe("on");
    expect(view?.byKey["1"]?.state).toBe("failing");
    expect(view?.byKey["2"]?.state).toBe("few");
    expect(view?.byKey["3"]?.state).toBe("fine");
    expect(view?.byKey["4"]?.text).toBe("Never failed in 25 presses");
    expect(view?.byKey["5"]).toBeUndefined();
    expect(view?.scope).toContain("per spell");
  });

  it("is null without a report, and survives a hostile intent", () => {
    expect(intentView(null)).toBeNull();
    const hostile = { ...body(constructed), intent: { switch: "on", spells: [{ spell_id: 1, presses: "x", failures: {} }], keys: [{ key: 1 }, null] } };
    expect(() => intentView(hostile as never)).not.toThrow();
    const odd = { ...body(constructed), intent: { switch: "on", spells: "x", keys: 4 } };
    expect(intentView(odd as never)?.state).toBe("off");
  });
});
