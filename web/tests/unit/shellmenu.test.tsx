import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { SiteNav, ShellProvider } from "@/components/SiteNav";
import { SIGNED_OUT, type ShellState } from "@/lib/nav";

// The menu of a visitor with no synced character (M30-13): Playwright runs on
// the demo, which has characters, so this renders the header's menu itself.
let path = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => path,
  useRouter: () => ({ push: () => undefined }),
}));

function menu(at: string, state: ShellState): string {
  path = at;
  return renderToStaticMarkup(
    <ShellProvider demo={state}>
      <SiteNav />
    </ShellProvider>,
  );
}

describe("the menu with no character to show", () => {
  it("has the five entries, the keys and matches ones going to their own pages", () => {
    const html = menu("/", SIGNED_OUT);
    const links = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/g)].map((m) => [m[1], m[2]?.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&")]);
    expect(links.slice(0, 4)).toEqual([
      ["/characters", "Characters & gear"],
      ["/keybinds", "Keybinds & macros"],
      ["/backups", "Backups"],
      ["/matches", "Matches"],
    ]);
    expect(html).toContain("More");
    expect(html).toContain("Sign in");
    expect(html).not.toContain("/c/");
  });

  it("marks the keys page and the matches page as their own sections", () => {
    for (const at of ["/keybinds", "/matches"]) {
      const tag = new RegExp(`<a [^>]*href="${at}"[^>]*>`).exec(menu(at, SIGNED_OUT))?.[0] ?? "";
      expect(tag).toContain('aria-current="page"');
    }
  });

  it("keeps More closed, with no popup attribute and no controlled list", () => {
    const html = menu("/", SIGNED_OUT);
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("aria-haspopup");
    expect(html).not.toContain("aria-controls");
  });

  it("signed in with a character, keys go to the character's page", () => {
    const html = menu("/", { signedIn: true, characters: [{ id: "abc", label: "One" }] });
    expect(html).toContain('href="/c/abc/keybinds"');
  });
});
