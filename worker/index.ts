/** Serve bounded public Wikimedia lookups apart from frozen research data. */
type Env = {
  ASSETS: { fetch: (r: Request) => Promise<Response> };
  EOA_USER_AGENT?: string;
};
function reply(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": status === 200 ? "public, max-age=300" : "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
const DAY = 86_400_000;
const FIRST_DAY = Date.parse("2015-07-01T00:00:00Z");
const WIKIMEDIA = "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/";
let freeAfter = 0;
let remaining = 30;

function takeBudget() {
  const now = Date.now();
  if (now >= freeAfter) {
    freeAfter = now + 60_000;
    remaining = 30;
  }
  if (remaining < 1) return false;
  remaining--;
  return true;
}

function stamp(day: number) {
  return new Date(day).toISOString().slice(0, 10);
}

function bounded(value: string | null, fallback: number, maximum: number) {
  if (value === null) return fallback;
  if (!/^-?\d{1,4}$/u.test(value)) return null;
  return Math.min(maximum, Math.max(0, Number(value)));
}

function seriesRequest(lang: string, params: URLSearchParams) {
  const title = params.get("title")?.trim().normalize("NFC") ?? "";
  const anchor = params.get("anchor") ?? "";
  const reference = Date.parse(anchor + "T00:00:00Z");
  const last = Math.floor(Date.now() / DAY) * DAY - DAY;
  const before = bounded(params.get("before"), 7, 90);
  const after = bounded(params.get("after"), 30, 365);
  if (!title || title.length > 180 || /^[.]+$/u.test(title) || /[\p{Cc}\p{Cs}#<>[\]{}|]/u.test(title)
    || !/^\d{4}-\d{2}-\d{2}$/u.test(anchor) || !Number.isFinite(reference) || stamp(reference) !== anchor
    || reference < FIRST_DAY || reference > last || before === null || after === null) return null;
  const canonical = title.replaceAll(" ", "_");
  const firstDay = Math.max(FIRST_DAY, reference - before * DAY);
  const lastDay = Math.min(last, reference + after * DAY);
  const start = stamp(firstDay);
  const end = stamp(lastDay);
  const dateCode = (day: string) => day.replaceAll("-", "") + "00";
  const url = new URL(`${WIKIMEDIA}${lang}.wikipedia.org/all-access/user/${encodeURIComponent(canonical)}/daily/${dateCode(start)}/${dateCode(end)}`);
  return { title, canonical, anchor, start, end, firstDay, lastDay, reference, url };
}

function upstream(url: URL, agent: string) {
  return fetch(url, {
    headers: { "User-Agent": agent, Accept: "application/json" },
    redirect: "manual",
    signal: AbortSignal.timeout(5500),
  });
}

async function articleSeries(request: NonNullable<ReturnType<typeof seriesRequest>>, lang: string, agent: string) {
  const response = await upstream(request.url, agent);
  if (!response.ok) {
    if (response.status === 404) return reply({ error: "not_found" }, 404);
    return reply({ error: "unavailable" }, response.status === 429 ? 429 : 502);
  }
  const payload = await response.json() as { items: {
    project: string; article: string; access: string; agent: string; granularity: string;
    timestamp: string; views: number;
  }[] };
  if (!Array.isArray(payload.items) || payload.items.length > 456) return reply({ error: "unavailable" }, 502);
  const data = new Map<number, number>();
  for (const item of payload.items) {
    if (item.project !== lang + ".wikipedia" || item.access !== "all-access" || item.agent !== "user"
      || item.granularity !== "daily" || !/^\d{8}00$/u.test(item.timestamp)
      || !Number.isSafeInteger(item.views) || item.views < 0) return reply({ error: "unavailable" }, 502);
    const reported = item.article.replaceAll(" ", "_");
    if (reported !== request.canonical && decodeURIComponent(reported) !== request.canonical) return reply({ error: "unavailable" }, 502);
    const date = `${item.timestamp.slice(0, 4)}-${item.timestamp.slice(4, 6)}-${item.timestamp.slice(6, 8)}`;
    const day = Date.parse(date + "T00:00:00Z");
    if (!Number.isFinite(day) || stamp(day) !== date || day < request.firstDay || day > request.lastDay || data.has(day)) {
      return reply({ error: "unavailable" }, 502);
    }
    data.set(day, item.views);
  }
  const daily = Array.from({ length: (request.lastDay - request.firstDay) / DAY + 1 }, (_, index) => {
    const day = request.firstDay + index * DAY;
    return { date: stamp(day), day: (day - request.reference) / DAY, views: data.get(day) ?? null };
  });
  return reply({
    edition: lang, title: request.title, anchor: request.anchor, start: request.start, end: request.end,
    retrieved: new Date().toISOString(), source: request.url.href, daily,
  });
}

export default {
  async fetch(request: Request, env: Env) {
    const { pathname, searchParams } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (pathname !== "/api/search" && pathname !== "/api/series") return reply({ error: "not_found" }, 404);
    if (request.method !== "GET") return reply({ error: "method" }, 405);
    const lang = searchParams.get("lang") || "en";
    if (!["id", "en"].includes(lang)) return reply({ error: "invalid_query" }, 400);
    const q = searchParams.get("q")?.trim().normalize("NFC") || "";
    const series = pathname === "/api/series" ? seriesRequest(lang, searchParams) : null;
    if (pathname === "/api/series" ? !series : (q.length < 2 || q.length > 100 || /[\p{Cc}\p{Cs}]/u.test(q))) {
      return reply({ error: "invalid_query" }, 400);
    }
    if (!env.EOA_USER_AGENT) return reply({ error: "live_disabled" }, 503);
    if (!takeBudget()) return reply({ error: "rate_limited" }, 429);
    try {
      if (series) return await articleSeries(series, lang, env.EOA_USER_AGENT);
      const url = new URL("https://" + lang + ".wikipedia.org/w/rest.php/v1/search/title");
      url.search = new URLSearchParams({ q, limit: "5" }).toString();
      const response = await upstream(url, env.EOA_USER_AGENT);
      if (!response.ok)
        return reply(
          { error: "unavailable" },
          response.status === 429 ? 429 : 502,
        );
      const body = (await response.json()) as { pages: { title: string }[] };
      if (!Array.isArray(body.pages)) throw Error();
      return reply({
        edition: lang,
        pages: body.pages
          .slice(0, 5)
          .filter((p) => typeof p?.title === "string")
          .map((p) => p.title),
      });
    } catch {
      return reply({ error: "unavailable" }, 502);
    }
  },
};
