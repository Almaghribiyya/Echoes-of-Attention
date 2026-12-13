import { number, tr } from "./views";

type LiveSeries = {
  edition: string; title: string; anchor: string; retrieved: string; source: string;
  daily: {date: string; day: number; views: number | null}[];
};

type ApiError = "invalid_query" | "live_disabled" | "rate_limited" | "not_found" | "unavailable" | "method" | "not_found" | string;

function explain(status: number, error: ApiError | null, kind: "search" | "series") {
  if (error === "invalid_query") {
    return kind === "search"
      ? tr("Use 2-100 characters without control symbols.", "Gunakan 2-100 karakter tanpa simbol kontrol.")
      : tr("Choose a valid title and UTC anchor date within the allowed range.", "Pilih judul dan tanggal jangkar UTC yang valid dalam rentang yang diizinkan.");
  }
  if (error === "live_disabled") return tr("Live Wikimedia access is disabled. Use the static catalog or configure a public contact User-Agent.", "Akses Wikimedia langsung sedang nonaktif. Gunakan katalog statis atau konfigurasi User-Agent kontak publik.");
  if (error === "rate_limited" || status === 429) return tr("The live budget is busy. Wait a minute, then retry or keep using the static catalog.", "Kuota live sedang sibuk. Tunggu sekitar satu menit, lalu coba lagi atau gunakan katalog statis.");
  if (error === "not_found" || status === 404) {
    return kind === "search"
      ? tr("No title matched this query. Try another spelling or switch edition.", "Tidak ada judul yang cocok. Coba ejaan lain atau ganti edisi.")
      : tr("This title has no available daily record for the selected window.", "Judul ini tidak memiliki catatan harian yang tersedia pada rentang terpilih.");
  }
  return tr("Live data are unavailable right now. The static catalog remains available.", "Data langsung belum tersedia saat ini. Katalog statis tetap dapat digunakan.");
}

async function errorInfo(response: Response) {
  try {
    const body = await response.json() as { error?: unknown };
    return typeof body?.error === "string" ? body.error as ApiError : null;
  } catch {
    return null;
  }
}

export function initializeLive() {
  const root = document.querySelector<HTMLDetailsElement>("[data-live]");
  if (!root) return;
  const part = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const form = part<HTMLFormElement>("[data-live-form]");
  const seriesForm = part<HTMLFormElement>("[data-live-series]");
  const status = part("[data-live-status]");
  const query = part<HTMLInputElement>("[data-live-query]");
  const edition = part<HTMLSelectElement>("[data-live-edition]");
  const results = part("[data-live-titles]");
  const date = part<HTMLInputElement>("[data-live-date]");
  const plot = part("[data-live-plot]");
  const table = part("[data-live-table]");
  const provenance = part("[data-live-provenance]");
  const seriesStatus = part("[data-live-series-status]");
  const lastDay = new Date(Date.now() - 86_400_000).toISOString().slice(0,10);
  date.max = lastDay;
  let selected = "";
  let search: AbortController | undefined;
  let series: AbortController | undefined;
  let timer: number | undefined;
  let redraw: (() => void) | undefined;
  new ResizeObserver(() => redraw?.()).observe(plot);

  function resetArticle() {
    series?.abort();
    redraw = undefined;
    table.hidden = true;
    plot.replaceChildren();
    provenance.replaceChildren();
    seriesStatus.textContent = "";
  }

  async function findTitles() {
    search?.abort();
    resetArticle();
    selected = "";
    seriesForm.hidden = true;
    results.replaceChildren();
    const q = query.value.trim();
    if (q.length < 2) {
      status.textContent = q ? tr("Enter at least two characters.", "Masukkan minimal dua karakter.") : "";
      return;
    }
    const controller = new AbortController();
    search = controller;
    status.textContent = tr("Searching Wikimedia…", "Mencari di Wikimedia…");
    try {
      const params = new URLSearchParams({ q, lang: edition.value });
      const response = await fetch("/api/search?" + params, { signal: controller.signal, credentials: "omit" });
      if (controller.signal.aborted) return;
      if (!response.ok) {
        status.textContent = explain(response.status, await errorInfo(response), "search");
        return;
      }
      const {pages} = await response.json() as {pages: unknown[]};
      if (controller.signal.aborted) return;
      const titles = Array.isArray(pages) ? pages.filter((title): title is string => typeof title === "string").slice(0,5) : [];
      status.textContent = titles.length ? tr("Select an article.", "Pilih artikel.") : tr("No title matches this search.", "Tidak ada judul yang cocok.");
      titles.forEach(title => {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = title;
        button.onclick = () => {
          resetArticle();
          selected = title;
          part("[data-live-chosen]").textContent = title + " · " + edition.value.toUpperCase();
          seriesForm.hidden = false;
          date.focus();
        };
        item.append(button);
        results.append(item);
      });
    } catch {
      if (!controller.signal.aborted) status.textContent = explain(502, null, "search");
    }
  }

  function queue() {
    search?.abort();
    resetArticle();
    seriesForm.hidden = true;
    selected = "";
    results.replaceChildren();
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { if (root?.open) void findTitles(); }, 350);
  }
  root.addEventListener("toggle", () => {
    if (!root.open) {
      window.clearTimeout(timer);
      search?.abort();
      resetArticle();
    }
  });
  query.oninput = queue;
  edition.onchange = queue;
  form.onsubmit = event => {
    event.preventDefault();
    window.clearTimeout(timer);
    void findTitles();
  };
  seriesForm.onsubmit = async event => {
    event.preventDefault();
    if (!selected || !date.reportValidity()) return;
    resetArticle();
    const controller = new AbortController();
    series = controller;
    const all = part<HTMLSelectElement>("[data-live-window]").value === "all";
    const query = new URLSearchParams({title:selected, lang:edition.value, anchor:date.value, before:all?"90":"7", after:all?"365":"30"});
    seriesStatus.textContent = tr("Loading recent Wikimedia data…","Memuat data Wikimedia…");
    try {
      const response = await fetch("/api/series?" + query, { signal: controller.signal, credentials: "omit" });
      if (controller.signal.aborted) return;
      if (!response.ok) { seriesStatus.textContent = explain(response.status, await errorInfo(response), "series"); return; }
      const data = await response.json() as LiveSeries;
      if (controller.signal.aborted) return;
      if (!Array.isArray(data.daily) || !data.daily.some(record=>record.views!==null)) {
        seriesStatus.textContent = tr("No daily counts are available for this window.","Tidak ada kunjungan harian yang tersedia untuk rentang ini.");
        return;
      }
      const { lineChart } = await import("./charts");
      if (controller.signal.aborted) return;
      seriesStatus.textContent = tr("Live article views", "Kunjungan artikel langsung");
      const source = new URL(data.source);
      if (source.protocol === "https:" && source.hostname === "wikimedia.org") {
        const link = document.createElement("a");
        link.href = source.href;
        link.textContent="Wikimedia Analytics";
        provenance.append(link, ` · ${tr("Retrieved", "Diambil")} ${data.retrieved}`);
      }
      redraw = () => lineChart(plot,[{label:data.title,values:data.daily.map(record=>record.views)}],{
        start:data.daily[0].day,end:Math.max(data.daily[0].day+1,data.daily.at(-1)!.day),
        title:data.title,unit:tr("Views per day","Kunjungan per hari"),
      });
      redraw();
      const rows = table.querySelector("tbody")!;
      rows.replaceChildren(...data.daily.map(record=>{
        const row=document.createElement("tr");
        [record.date,String(record.day),number(record.views)].forEach(value=>{row.insertCell().textContent=value;});
        return row;
      }));
      table.hidden=false;
    } catch {
      if (!controller.signal.aborted) seriesStatus.textContent = explain(502, null, "series");
    }
  };
}
