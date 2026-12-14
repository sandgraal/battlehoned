import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CopyCommand } from "@/components/addons/CopyCommand";
import { localCommand, REFUSED_UNSAFE } from "@/lib/addons";

describe("CopyCommand", () => {
  it("offers Copy for a safe command", () => {
    const html = renderToStaticMarkup(<CopyCommand {...localCommand("addons", "scan")} label="Scan" />);
    expect(html).toContain(">Copy<");
    expect(html).not.toContain("disabled");
  });

  it("shows an unsafe command escaped, with Copy disabled and why", () => {
    const made = localCommand("addons", "updates", "--", "A\u001b[201~\u0015touch /tmp/x\n");
    const html = renderToStaticMarkup(<CopyCommand {...made} label="Ask GitHub" />);
    expect(html).toContain('data-refused="true"');
    expect(html).toMatch(/<button[^>]*disabled/);
    expect(html).toContain("No copy");
    expect(html).toContain("⟨U+001B⟩");
    expect(html).toContain(REFUSED_UNSAFE.slice(0, 40));
    expect(html).not.toMatch(/[\u0000-\u001f]/);
  });
});
