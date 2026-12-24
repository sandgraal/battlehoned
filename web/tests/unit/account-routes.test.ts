import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as deleteRoute } from "@/app/api/account/delete/route";
import { POST as unlinkRoute } from "@/app/api/account/unlink/route";

// The two route files, called through their exported POST with a fake store
// (no Supabase, ADR-0012): each removes the session's art, then the account.
const log: string[] = [];
vi.mock("@/lib/playerstore", () => ({
  playerStore: () => ({
    userOf: (t: string) => Promise.resolve(t === "TOKEN" ? "user-1" : null),
    removeArt: (id: string) => (log.push(`art:${id}`), Promise.resolve()),
    deleteAccount: (id: string) => (log.push(`account:${id}`), Promise.resolve()),
  }),
}));

const call = (post: typeof deleteRoute, path: string) =>
  post(
    new Request(`https://site.example/api/account/${path}`, {
      method: "POST",
      headers: { origin: "https://site.example", cookie: "__Host-wl_access=TOKEN" },
    }),
  );

describe("account routes", () => {
  beforeEach(() => {
    log.length = 0;
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://site.example");
  });

  it.each([
    ["delete", deleteRoute],
    ["unlink", unlinkRoute],
  ])("%s removes the art, then the account", async (path, post) => {
    const res = await call(post, path);
    expect(res.status).toBe(200);
    expect(log).toEqual(["art:user-1", "account:user-1"]);
  });
});
