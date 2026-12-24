import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ItemResults } from "@/components/lookupitems/ItemResults";
import { FlavorSelect } from "@/components/requests/FlavorSelect";
import { RequestState } from "@/components/requests/RequestState";
import { flavorChoice, flavorFolders } from "@/lib/flavorchoice";
import { GAMEDATA_CREDIT, itemSearchView } from "@/lib/gamedata";
import { pollRequest, REASON_WORDS, requestProblem, shareRequestProblem, type ReadRequest } from "@/lib/requests";
import { handleQueueRequest } from "@/lib/requestRoutes";

import itemSearch from "../../fixtures/blizzard/item-search.json";

// What the request pages show and how a poll ends (M27-24 to M27-26). No network.

describe("RequestState", () => {
  it("shows the waiting state with the opt-in words", () => {
    const html = renderToStaticMarkup(<RequestState progress={{ phase: "waiting", id: "x" }} />);
    expect(html).toContain('data-testid="request-waiting"');
    expect(html).toContain("Waiting for your PC");
    expect(html).toContain("battlehoned sync requests on");
  });

  it("shows a retry after the page gave up, and a sign-in notice on 401", () => {
    const html = renderToStaticMarkup(<RequestState progress={{ phase: "gave-up", id: "x" }} retry={() => undefined} />);
    expect(html).toContain("request-retry");
    expect(renderToStaticMarkup(<RequestState progress={{ phase: "signed-out" }} />)).toContain("You are signed out");
  });

  it("shows a result as text, never markup", () => {
    const html = renderToStaticMarkup(
      <RequestState progress={{ phase: "done", view: { status: "answered", result: { a: "<b>x</b>" }, answeredAt: null } }} />,
    );
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).not.toContain("<b>");
  });
});

describe("item results", () => {
  const view = itemSearchView({ region: "us", text: "linen" }, itemSearch, "2026-12-14T12:00:00.000Z");

  it("credits Blizzard and shows when the data was fetched", () => {
    const html = renderToStaticMarkup(<ItemResults result={{ status: "ok", view, cached: false }} />);
    expect(html).toContain('data-testid="items-source"');
    expect(html).toContain(GAMEDATA_CREDIT.replace("'", "&#x27;"));
    expect(html).toContain("Blizzard Entertainment");
    expect(html).toContain("Fetched");
  });

  it("says a wrong namespace in its own words", () => {
    const html = renderToStaticMarkup(<ItemResults result={{ status: "unknown-api" }} />);
    expect(html).toContain("namespace is not confirmed");
  });
});

describe("pollRequest", () => {
  const reply = (status: number, body: unknown = {}) => () => Promise.resolve(new Response(JSON.stringify(body), { status }));
  function clock() {
    let t = 0;
    return { sleep: (ms: number) => { t += ms; return Promise.resolve(); }, now: () => t };
  }

  it("gives up after the limit while the request stays pending", async () => {
    const c = clock();
    const end = await pollRequest("id", { send: reply(200, { status: "pending", expiresAt: "x" }), ...c, alive: () => true, pollMs: 1000, limitMs: 5000 });
    expect(end).toEqual({ end: "gave-up" });
  });

  it("ends as signed-out on a 401 and as a view when answered", async () => {
    const c = clock();
    expect(await pollRequest("id", { send: reply(401), ...c, alive: () => true })).toEqual({ end: "signed-out" });
    const done = await pollRequest("id", { send: reply(200, { status: "expired" }), ...c, alive: () => true });
    expect(done).toEqual({ end: "view", view: { status: "expired" } });
  });

  it("stops quietly when a newer request replaced it", async () => {
    expect(await pollRequest("id", { send: reply(200), ...clock(), alive: () => false })).toEqual({ end: "stopped" });
  });
});

describe("the arguments cap", () => {
  it("refuses what the table's 196,608-byte cap would", () => {
    const s = "a".repeat(100_000);
    expect(requestProblem("share diff", { flavor: null, texts: [s, s], config: false })).toMatch(/too long/);
    expect(requestProblem("share show", { text: "a\n".repeat(65_536) })).toMatch(/too long/);
  });

  it("the share page says so, with its own words, for a pair too long together", () => {
    const s = "a".repeat(100_000);
    const request: ReadRequest = { command: "share diff", args: { flavor: null, texts: [s, s], config: false } };
    expect(shareRequestProblem([s, s], request)).toMatch(/too long to send/);
    expect(shareRequestProblem(["abcdefgh", "ijklmnop"], null)).toBeNull();
  });

  it("refuses an oversize body by its declared length, before reading it", async () => {
    let read = false;
    const request = new Request("https://site.example/api/requests", {
      method: "POST",
      headers: { origin: "https://site.example", "content-type": "application/json", cookie: "__Host-wl_access=alice.token.value", "content-length": "9999999" },
      body: "{}",
    });
    request.text = () => {
      read = true;
      return Promise.resolve("{}");
    };
    const res = await handleQueueRequest(request, {
      env: {
        NEXT_PUBLIC_SITE_URL: "https://site.example",
        NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
      },
      client: () => ({
        auth: { getUser: () => Promise.resolve({ error: null }) },
        from: () => {
          throw new Error("not asked");
        },
      }),
    });
    expect(res.status).toBe(413);
    expect(read).toBe(false);
  });
});

describe("the game version choice", () => {
  const install = { flavors: [{ folder: "_b_" }, { folder: "_a_" }, { folder: "../x" }, { folder: "_a_" }, 7] };

  it("lists the install's folders, valid names once, sorted", () => {
    expect(flavorFolders(install)).toEqual(["_a_", "_b_"]);
    expect(flavorFolders({ nope: 1 })).toEqual([]);
  });

  it("sends a folder only when there is a choice and it is one of them", () => {
    expect(flavorChoice(["_a_", "_b_"], "_b_")).toBe("_b_");
    expect(flavorChoice(["_a_", "_b_"], "")).toBeNull();
    expect(flavorChoice(["_a_", "_b_"], "_c_")).toBeNull();
    expect(flavorChoice(["_a_"], "_a_")).toBeNull();
    expect(flavorChoice([], "_a_")).toBeNull();
  });

  it("shows the selector only with more than one version", () => {
    const none = () => undefined;
    expect(renderToStaticMarkup(<FlavorSelect flavors={["_a_"]} value="" onChange={none} />)).toBe("");
    const html = renderToStaticMarkup(<FlavorSelect flavors={["_a_", "_b_"]} value="" onChange={none} />);
    expect(html).toContain("Let my PC choose");
    expect(html).toContain('value="_b_"');
  });

  it("says no character is opted in for not_opted_in, and never tells the player to turn read requests on", () => {
    const html = renderToStaticMarkup(
      <RequestState progress={{ phase: "done", view: { status: "refused", reason: "not_opted_in" } }} />,
    );
    expect(html).toContain("opted into reports");
    expect(html).toContain("battlehoned sync scopes --character NAME --on reports");
    expect(html).not.toContain("requests on");
    expect(html).not.toContain("turned off");
    expect(REASON_WORDS.not_opted_in).not.toMatch(/read requests/i);
  });

  it("says a refused request needs a version, in plain words", () => {
    const html = renderToStaticMarkup(
      <RequestState progress={{ phase: "done", view: { status: "refused", reason: "invalid" } }} />,
    );
    expect(html).toContain("pick the game version");
  });
});
