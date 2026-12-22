import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import constructed from "../../fixtures/keybinds/constructed/char-binds.json";
import real from "../../fixtures/reports/char-binds.json";
import { IntentLines } from "@/components/keybinds/IntentLines";
import { IntentNote } from "@/components/keybinds/IntentNote";
import { intentView } from "@/lib/intent";
import { readReport } from "@/lib/reports";

// M25-34: what a key's cast-intent line can be. The lines are made by wowlab's
// `intentlog` (one rule for the CLI and the site) and only displayed here. The
// "constructed" fixture is labelled so (L8): the real capture has no intent
// record yet (the owner's in-game run is owed), so `real` is the "never on"
// report. Each state is also rendered, so the markup is checked, not only the
// view.

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error("expected a value");
  return v;
}

const body = (r: { body: unknown }) => {
  const read = readReport("char binds", r.body);
  if (!read) throw new Error("the fixture must have the kind's shape");
  return read;
};

describe("the view of a constructed char binds report", () => {
  const view = intentView(body(constructed));

  it("gives each key the states of its spell: failing, too few, fine", () => {
    expect(view?.switch).toBe("on");
    expect(view?.byKey["1"]?.lines[0]?.state).toBe("failing");
    expect(view?.byKey["1"]?.lines[0]?.text).toBe(
      "Fails 22% of the time: 9 of 40 attempts the game reported were refused; 3 interrupted (Out of range.)",
    );
    expect(view?.byKey["2"]?.lines[0]?.state).toBe("few");
    expect(view?.byKey["2"]?.lines[0]?.text).not.toContain("%");
    expect(view?.byKey["3"]?.lines[0]?.state).toBe("fine");
  });

  it("shows a macro key the spells its body casts, and says why a key has none", () => {
    expect(view?.byKey.F1?.via).toBe("macro");
    expect(view?.byKey.F1?.lines.map((l) => l.name)).toEqual(["Fear"]);
    expect(view?.byKey["4"]?.lines).toEqual([]);
    expect(view?.byKey["4"]?.why).toContain("another rank");
    expect(view?.byKey.F2?.why).toContain("pet");
  });

  it("says what the counts are as of, and what was lost", () => {
    expect(view?.status).toContain("as of your last logout or /reload, counted since 2025-12-06");
    expect(view?.limits).toContain("4 events were not kept");
    expect(view?.scope).toContain("per spell");
    expect(view?.scope).toContain("macros, addons and shared keys");
  });
});

describe("the view of a report that never had the switch on", () => {
  it("never: one line saying how to turn it on, and nothing per key", () => {
    const view = intentView(body(real));
    expect(view?.switch).toBe("never");
    expect(view?.status).toContain("/wowlab intent on");
    expect(view?.byKey).toEqual({});
    expect(view?.scope).toBe("");
  });

  it("an older report with no intent reads the same, and renders", () => {
    const older: Record<string, unknown> = { ...real.body };
    delete older.intent;
    const read = readReport("char binds", older);
    expect(read).not.toBeNull();
    expect(intentView(read)?.switch).toBe("never");
  });

  it("is null without a report, and survives a hostile intent", () => {
    expect(intentView(null)).toBeNull();
    const hostile = { ...body(constructed), intent: { switch: "on", spells: [{ spell_id: 1, state: "x", text: {} }], keys: [{ key: 1 }, null] } };
    expect(() => intentView(hostile as never)).not.toThrow();
    const odd = { ...body(constructed), intent: { switch: "on", spells: "x", keys: 4 } };
    expect(intentView(odd as never)?.switch).toBe("never");
    const dormant = { ...body(constructed), intent: { ...constructed.body.intent, switch: "dormant", status: "The game could not be asked for cast events" } };
    expect(intentView(dormant as never)?.switch).toBe("dormant");
  });
});

describe("the rendered lines of the constructed fixture", () => {
  const view = must(intentView(body(constructed)));
  const key = (k: string) => must(view.byKey[k]);

  it("a key's Casts lines: failing, few and fine, with the per-spell words", () => {
    const failing = renderToStaticMarkup(<IntentLines view={key("1")} />);
    expect(failing).toContain('data-state="failing"');
    expect(failing).toContain("Fails 22% of the time");
    expect(failing).toContain("Counted per spell, not per key or macro.");
    expect(renderToStaticMarkup(<IntentLines view={key("2")} />)).toContain('data-state="few"');
    expect(renderToStaticMarkup(<IntentLines view={key("3")} />)).toContain('data-state="fine"');
  });

  it("a macro key names each spell; a key with none says why", () => {
    const macro = renderToStaticMarkup(<IntentLines view={key("F1")} />);
    expect(macro).toContain("<strong>Fear: </strong>");
    const none = renderToStaticMarkup(<IntentLines view={key("4")} />);
    expect(none).toContain('data-testid="key-intent-why"');
    expect(none).toContain("another rank");
  });

  it("escapes what a line holds", () => {
    const hostile = {
      ...body(constructed),
      intent: {
        ...constructed.body.intent,
        spells: [{ ...constructed.body.intent.spells[0], text: "<b>a\u202eb</b>" }],
        keys: [{ key: "1", command: "ACTIONBUTTON1", via: "spell", spells: [constructed.body.intent.spells[0]?.spell_id], why_none: null }],
      },
    };
    const html = renderToStaticMarkup(<IntentLines view={must(must(intentView(hostile as never)).byKey["1"])} />);
    expect(html).not.toContain("<b>a");
    expect(html).toContain("⟨U+202E⟩");
  });

  it("the page's one quiet line: how to turn it on, or as-of, losses and scope", () => {
    const never = renderToStaticMarkup(<IntentNote view={must(intentView(body(real)))} />);
    expect(never).toContain('data-switch="never"');
    expect(never).toContain("/wowlab intent on");
    const on = renderToStaticMarkup(<IntentNote view={view} />);
    expect(on).toContain('data-switch="on"');
    expect(on).toContain("as of your last logout or /reload");
    expect(on).toContain("4 events were not kept");
    expect(on).toContain("Counts are per spell");
  });
});
