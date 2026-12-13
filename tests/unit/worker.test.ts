import { it, expect, vi, afterEach } from "vitest";
import worker from "../../worker/index";
const env = {
  ASSETS: { fetch: async () => new Response("asset") },
  EOA_USER_AGENT: "EchoesTests/1.0",
};
const run = (path: string) =>
  worker.fetch(new Request("https://example.org" + path), env);
afterEach(() => vi.unstubAllGlobals());
it("passes static paths through", async () =>
  expect(await (await run("/")).text()).toBe("asset"));
it("rejects unsupported editions", async () =>
  expect((await run("/api/search?lang=x&q=abc")).status).toBe(400));
it("requires a useful prefix", async () =>
  expect((await run("/api/search?q=z")).status).toBe(400));
it("refuses write methods", async () =>
  expect(
    (
      await worker.fetch(
        new Request("https://example.org/api/search", { method: "POST" }),
        env,
      )
    ).status,
  ).toBe(405));
it("keeps live disabled by default", async () =>
  expect(
    (
      await worker.fetch(
        new Request("https://example.org/api/search?q=hello"),
        { ASSETS: env.ASSETS },
      )
    ).status,
  ).toBe(503));
it("handles rate limits", async () => {
  vi.stubGlobal("fetch", async () => new Response(null, { status: 429 }));
  expect((await run("/api/search?q=hello")).status).toBe(429);
});
it("restricts upstream and filters results", async () => {
  const f = vi.fn(async (_url: URL) =>
    Response.json({ pages: [{ title: "Gerhana" }, {}] }),
  );
  vi.stubGlobal("fetch", f);
  expect(await (await run("/api/search?lang=id&q=gerhana")).json()).toEqual({
    edition: "id",
    pages: ["Gerhana"],
  });
  expect(f.mock.calls[0][0].hostname).toBe("id.wikipedia.org");
});
it("survives outage", async () => {
  vi.stubGlobal("fetch", async () => {
    throw Error();
  });
  expect((await run("/api/search?q=hello")).status).toBe(502);
});

it("clamps a Unicode article lookup and preserves recorded zero and missing", async () => {
  const upstream = vi.fn(async (_url: URL) => Response.json({ items: [{
    project: "id.wikipedia", article: "Éclipse_totale", access: "all-access",
    agent: "user", granularity: "daily", timestamp: "2024010100", views: 0,
  }] }));
  vi.stubGlobal("fetch", upstream);
  const response = await run("/api/series?lang=id&title=%C3%89clipse%20totale&anchor=2024-01-01&before=-5&after=1");
  const result = await response.json();
  expect(upstream.mock.calls[0][0].hostname).toBe("wikimedia.org");
  expect(upstream.mock.calls[0][0].pathname).toContain("%C3%89clipse_totale");
  expect(result.daily).toEqual([
    { date: "2024-01-01", day: 0, views: 0 },
    { date: "2024-01-02", day: 1, views: null },
  ]);
});

it("validates UTC dates and disables live series without contact", async () => {
  expect((await run("/api/series?title=Earth&anchor=2024-02-30")).status).toBe(400);
  expect((await run("/api/series?title=Earth&anchor=2099-02-01")).status).toBe(400);
  const response = await worker.fetch(
    new Request("https://example.org/api/series?title=Earth&anchor=2024-02-01"),
    { ASSETS: env.ASSETS },
  );
  expect(await response.json()).toEqual({ error: "live_disabled" });
});

it("rejects duplicate days and handles an unavailable article", async () => {
  const entry = { project: "en.wikipedia", article: "Earth", access: "all-access",
    agent: "user", granularity: "daily", timestamp: "2024020100", views: 9 };
  const mock = vi.fn()
    .mockResolvedValueOnce(Response.json({ items: [entry, entry] }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", mock);
  expect((await run("/api/series?title=Earth&anchor=2024-02-01")).status).toBe(502);
  expect((await run("/api/series?title=Earth&anchor=2024-02-01")).status).toBe(404);
});

it("uses manual redirects with the Worker compatibility date", async () => {
  const mock = vi.fn(async (_url: URL, _init: RequestInit) => new Response(null, { status: 302 }));
  vi.stubGlobal("fetch", mock);
  expect((await run("/api/search?q=Earth")).status).toBe(502);
  expect((await run("/api/series?title=Earth&anchor=2024-02-01")).status).toBe(502);
  expect(mock.mock.calls.map(([, init]) => init.redirect)).toEqual(["manual", "manual"]);
});
