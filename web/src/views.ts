import { attentionMilestones, describeAttention, hasValidConfirmation } from "./attention";
import type { EventInfo, SeriesData, SeriesInfo } from "./catalog";
import type { Curve, LineOptions } from "./charts";
const payloads = new Map<string, Promise<unknown>>();
const localized = () => document.documentElement.lang === "id";
export const tr = (en: string, id: string) => localized() ? id : en;
export const number = (value: number | null | undefined) => value == null ? "—"
  : new Intl.NumberFormat(localized() ? "id-ID" : "en-US", { maximumFractionDigits: 2 }).format(value);
export const shortLabel = (event: EventInfo) => tr(event.en, event.id_label);
const season = (range: string): [number, number] => range === "all" ? [-90, 365] : [-7, 30];
const isEdition = (edition: string | null) => edition === "en" || edition === "id";
export const dayDate = (anchor: string, day: number) => new Date(Date.parse(anchor) + day * 86400000).toISOString().slice(0, 10);
const part = (root: ParentNode, selector: string) => root.querySelector<HTMLElement>(selector)!;
const field = (root: ParentNode, selector: string) => root.querySelector<HTMLSelectElement>(selector)!;
const button = (root: ParentNode, selector: string) => root.querySelector<HTMLButtonElement>(selector)!;
const link = (root: ParentNode, selector: string) => root.querySelector<HTMLAnchorElement>(selector)!;

export function loadJSON<T>(path: string) {
  if (!payloads.has(path)) {
    const value = fetch(path).then(response => {
      if (!response.ok) throw new Error("Data request failed");
      return response.json() as Promise<T>;
    }).catch(error => {
      payloads.delete(path);
      throw error;
    });
    payloads.set(path, value);
  }
  return payloads.get(path) as Promise<T>;
}

export async function loadSeries(row: SeriesInfo): Promise<SeriesData> {
  const data = await loadJSON<SeriesData>(row.path);
  if (data.event.id !== row.event.id || data.lang !== row.lang || data.views.length !== 456) {
    throw new Error("Published series does not match index");
  }
  return { ...row, views: data.views };
}

function replaceQuery(query: Record<string, string>) {
  const url = new URL(location.pathname, location.origin);
  Object.entries(query).forEach(([key, value]) => { if (value) url.searchParams.set(key, value); });
  url.hash = location.hash;
  if (url.href !== location.href) history.replaceState(null, "", url);
  return url.href;
}

function setText(root: ParentNode, selector: string, text: string) {
  part(root, selector).textContent = text;
}

function selectIfAllowed(select: HTMLSelectElement, value: string | null) {
  if (value !== null && [...select.options].some(option => option.value === value)) select.value = value;
}

function element<K extends keyof HTMLElementTagNameMap>(name: K, content = "") {
  const node = document.createElement(name);
  node.textContent = content;
  return node;
}

function addLink(parent: HTMLElement, label: string, href: string) {
  const node = element("a", label);
  node.href = href;
  parent.append(node);
}

export async function initializeExplorer() {
  const root = document.querySelector<HTMLElement>("[data-explorer]");
  if (!root) return;
  const form = root.querySelector<HTMLFormElement>("[data-filters]")!;
  const edition = field(form, "[name=edition]");
  const index = part(root, "[data-cards]");
  const cards = [...root.querySelectorAll<HTMLElement>("[data-catalog-card]")];
  const small = part(root, "[data-small-area]");
  const show = button(root, "[data-multiples]");
  const random = button(root, "[data-random]");
  const searchInput = form.querySelector<HTMLInputElement>('[name="query"]')!;
  searchInput.value = new URLSearchParams(location.search).get("q") ?? "";
  const normalize = (value: string) => value.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  let visible = cards;
  let ticket = 0;
  let paintSmall: (() => void) | undefined;
  const area = part(root, "[data-small-charts]");
  new ResizeObserver(() => paintSmall?.()).observe(area);
  selectIfAllowed(edition, new URLSearchParams(location.search).get("edition"));
  async function drawMultiple() {
    const current = ++ticket;
    paintSmall = undefined;
    area.replaceChildren();
    if (small.hidden || visible.length === 0) return;
    try {
      const rows: SeriesInfo[] = visible.slice(0, 6).flatMap(card => {
        const series = JSON.parse(card.dataset.rows ?? "[]") as SeriesInfo[];
        const row = series.find(item => item.lang === (edition.value || "en")) ?? series[0];
        return row ? [row] : [];
      });
      const [{ lineChart }, series] = await Promise.all([import("./charts"), Promise.all(rows.map(loadSeries))]);
      if (current !== ticket) return;
      const maximum = Math.max(1, ...series.flatMap(row => row.views.slice(83, 121).filter((value): value is number => value !== null)));
      const panels = series.map(row => {
        const panel = element("article");
        panel.className = "event-card";
        addLink(panel, shortLabel(row.event), `${tr("/", "/id/")}event/${row.event.id}/?edition=${row.lang}`);
        panel.append(element("p", row.lang.toUpperCase() + " · " + row.version));
        const plot = element("div");
        plot.className = "sparkline";
        panel.append(plot);
        area.append(panel);
        return { row, plot };
      });
      paintSmall = () => panels.forEach(({ row, plot }) => lineChart(plot, [{ label: shortLabel(row.event), values: row.views.slice(83, 121) }], {
        start: -7, end: 30, title: shortLabel(row.event), unit: tr("Views per day", "Kunjungan per hari"), sharedMax: maximum,
      }));
      paintSmall();
    } catch {
      if (current === ticket) area.append(element("p", tr("Charts are unavailable. Open an event for its record.", "Grafik tidak tersedia. Buka peristiwa untuk melihat catatannya.")));
    }
  }
  function update() {
    const params = new FormData(form);
    const query = normalize(searchInput.value);
    visible = cards.filter(card => {
      const { category, scope, date, search, editions } = card.dataset;
      const match = (!params.get("category") || params.get("category") === category)
        && (!params.get("scope") || params.get("scope") === scope)
        && (!params.get("year") || params.get("year") === date?.slice(0, 4))
        && (!edition.value || editions?.split(" ").includes(edition.value))
        && (!query || normalize(search ?? "").includes(query));
      card.hidden = !match;
      const target = card.querySelector<HTMLAnchorElement>("h3 a")!;
      const uri = new URL(target.href);
      if (edition.value) uri.searchParams.set("edition", edition.value);
      else uri.searchParams.delete("edition");
      target.href = uri.href;
      return match;
    });
    visible.sort((a, b) => params.get("order") === "name"
      ? (a.dataset.title ?? "").localeCompare(b.dataset.title ?? "")
      : (a.dataset.date ?? "").localeCompare(b.dataset.date ?? "") * (params.get("order") === "early" ? 1 : -1));
    visible.forEach(card => index.append(card));
    setText(root!, "[data-result-count]", visible.length
      ? `${number(visible.length)} ${tr("matching events", "peristiwa cocok")}`
      : tr("No matching events. Clear or change the filters.", "Tidak ada hasil. Hapus atau ubah filter."));
    random.disabled = !visible.length;
    replaceQuery({ q: searchInput.value.trim(), edition: edition.value });
    void drawMultiple();
  }
  form.addEventListener("submit", event => event.preventDefault());
  form.addEventListener("input", update);
  button(root, "[data-clear-filters]").onclick = () => { form.reset(); update(); };
  random.onclick = () => visible[Math.floor(Math.random() * visible.length)]?.querySelector("a")?.click();
  show.onclick = () => {
    small.hidden = !small.hidden;
    show.setAttribute("aria-expanded", String(!small.hidden));
    void drawMultiple();
  };
  update();
}

async function chartPanel(root: HTMLElement) {
  const { lineChart } = await import("./charts");
  const panel = part(root, "[data-chart-panel]");
  const plot = part(panel, "[data-plot]");
  const slider = panel.querySelector<HTMLInputElement>("[data-day]")!;
  const key = part(panel, "[data-legend]");
  const live = panel.querySelector<HTMLElement>("[data-day-live]");
  let curves: Curve[] = [];
  let opts: LineOptions = { start: -7, end: 30, title: "", unit: "" };
  let calendar: string | undefined;
  let changeCursor = (_day: number) => {};
  function move(day: number) {
    slider.value = String(day);
    const value = [calendar ? dayDate(calendar, day) : tr("Day", "Hari"), String(day), ...curves.map(curve => `${curve.label} ${number(curve.values[day - opts.start])} ${opts.unit}`)].join(" ? ");
    setText(panel, "[data-day-value]", value);
    if (live) live.textContent = value;
    slider.setAttribute("aria-valuetext", value);
  }
  function draw() {
    if (!curves.length || !(panel.closest("details") as HTMLDetailsElement)?.open) return;
    ({ track: changeCursor } = lineChart(plot, curves, { ...opts, cursor: +slider.value, onDay: move }));
  }
  slider.oninput = () => { changeCursor(+slider.value); move(+slider.value); };
  new ResizeObserver(draw).observe(plot);
  return {
    show(lines: Curve[], options: LineOptions, _source: string, message: string, date?: string) {
      curves = lines;
      opts = options;
      calendar = date;
      plot.replaceChildren();
      key.replaceChildren(...curves.map(curve => element("li", curve.label)));
      slider.min = String(opts.start);
      slider.max = String(opts.end);
      slider.disabled = !lines.length;
      setText(panel, "[data-chart-status]", message);
      if (lines.length) { move(Math.max(opts.start, Math.min(+slider.value || 0, opts.end))); draw(); }
      else { setText(panel, "[data-day-value]", ""); if (live) live.textContent = ""; }
    },
  };
}

export async function initializeDetail() {
  const root = document.querySelector<HTMLElement>("[data-detail]");
  if (!root) return;
  const disclosure = part(root, "[data-chart-disclosure]") as HTMLDetailsElement;
  let view: Awaited<ReturnType<typeof chartPanel>> | undefined;
  const getView = async () => view ??= await chartPanel(root);
  const records = JSON.parse(root.dataset.series ?? "[]") as SeriesInfo[];
  const edition = field(root, "[data-edition]");
  const range = field(root, "[data-window]");
  const query = new URLSearchParams(location.search);
  for (const [control, key] of [[edition, "edition"], [range, "window"]] as const) {
    selectIfAllowed(control, query.get(key));
  }
  if (!isEdition(query.get("edition"))) {
    const preferred = localized() ? "id" : "en";
    edition.value = records.find(row => row.lang === preferred && row.n)?.lang
      ?? records.find(row => row.n)?.lang ?? preferred;
  }
  let request = 0;
  const current = () => records.find(row => row.lang === edition.value)!;
  const retry = button(root, "[data-retry]");
  const peakDate = part(root, "[data-peak-date]");
  async function update() {
    const ticket = ++request;
    const row = current();
    const m = row.metric;
    if (document.activeElement === retry) edition.focus();
    retry.hidden = true;
    peakDate.textContent = m.peak_day === null ? "" :
      tr("Peak date in the event window", "Tanggal puncak dalam jendela peristiwa")
      + " · " + dayDate(row.event.date, m.peak_day) + " UTC";
    peakDate.hidden = m.peak_day === null;
    const [start, end] = season(range.value);
    const opts = { start, end, title: row.title ?? shortLabel(row.event), unit: tr("Views per day", "Kunjungan per hari"), threshold: m.threshold, eventMarker: tr("Event date", "Tanggal peristiwa"), peakMarker: m.peak_day === null || m.peak === null ? undefined : { day: m.peak_day, value: m.peak, label: tr("Peak views", "Puncak kunjungan") } };
    const source = part(root!, "[data-series-source]");
    source.textContent = row.lang === "id" ? "Wikipedia Indonesia" : "English Wikipedia";
    if (row.title) {
      source.append(" · ");
      addLink(source, row.title, `https://${row.lang}.wikipedia.org/wiki/${encodeURIComponent(row.title.replaceAll(" ", "_"))}`);
    }
    source.append(" · ", tr("Data through ", "Data sampai "), row.cutoff, " UTC");
    const status = describeAttention(row, localized() ? "id" : "en");
    setText(root!, "[data-attention]", status);
    const milestones = part(root!, "[data-milestones]");
    milestones.replaceChildren(...attentionMilestones(row, localized() ? "id" : "en").map(item => {
      const li = element("li"); li.append(element("strong", item.label), element("span", item.value)); return li;
    }));
    const early = part(root!, "[data-early-peak]");
    early.hidden = m.peak_day === null || m.peak_day >= 0;
    link(root!, "[data-compare-link]").href = `${tr("/", "/id/")}compare/?${new URLSearchParams({ a: row.event.id, edition: row.lang })}`;
    replaceQuery({ edition: edition.value, window: range.value });
    if (!disclosure.open) return;
    const chart = await getView();
    if (ticket !== request || !disclosure.open) return;
    if (!row.n) {
      chart.show([], opts, row.version, tr("No observations for this edition. Choose the other edition.", "Edisi ini tidak memiliki pengamatan. Pilih edisi lain."));
      return;
    }
    chart.show([], opts, row.version, tr("Loading observations…", "Memuat pengamatan…"));
    try {
      const series = await loadSeries(row);
      if (ticket !== request) return;
      if (!hasValidConfirmation(row, series.views)) {
        setText(root!, "[data-attention]", tr("There is too little data to estimate a duration.", "Data belum cukup untuk menghitung durasi."));
        part(root!, "[data-milestones]").replaceChildren();
        chart.show([], opts, row.version, tr("The published milestone could not be confirmed.", "Milestone yang dipublikasikan tidak dapat dikonfirmasi."));
        return;
      }
      const lines = [{ label: tr("Observed", "Teramati"), values: series.views.slice(start + 90, end + 91) }];
      chart.show(lines, opts, `Wikimedia Analytics · ${row.version} · ${row.event.date}`, status, row.event.date);
    } catch {
      if (ticket === request) {
        chart.show([], opts, row.version, tr("Could not load data. Try again.", "Data gagal dimuat. Coba lagi."));
        retry.hidden = false;
      }
    }
  }
  [edition, range].forEach(control => { control.onchange = () => void update(); });
  retry.onclick = () => void update();
  disclosure.addEventListener("toggle", () => { if (disclosure.open) void update(); else request++; });
  await update();
}

export async function initializeCompare() {
  const root = document.querySelector<HTMLElement>("[data-compare]");
  if (!root) return;
  const disclosure = part(root, "[data-chart-disclosure]") as HTMLDetailsElement;
  let view: Awaited<ReturnType<typeof chartPanel>> | undefined;
  const getView = async () => view ??= await chartPanel(root);
  const records = JSON.parse(root.dataset.series ?? "[]") as SeriesInfo[];
  const edition = field(root, "[data-edition]");
  const range = field(root, "[data-window]");
  const cases = [...root.querySelectorAll<HTMLSelectElement>("[data-case]")];
  const query = new URLSearchParams(location.search);
  for (const [control, key] of [[edition, "edition"], [range, "window"], ...cases.map((control, index) => [control, ["a", "b", "c"][index]] as const)] as const) {
    selectIfAllowed(control, query.get(key));
  }
  if (!isEdition(query.get("edition"))) edition.value = localized() ? "id" : "en";
  const keys = ["a", "b", "c"];
  if (!keys.some(key => query.has(key))) {
    selectIfAllowed(cases[0], "eclipse");
    selectIfAllowed(cases[1], "webb-first-images");
  }
  part(root, "[data-retired-selection]").hidden = !keys.some((key, index) =>
    Boolean(query.get(key) && query.get(key) !== cases[index].value));

  let request = 0;
  async function update() {
    const ticket = ++request;
    const chosen = cases.map(control => control.value);
    const ids = [...new Set(chosen.filter(Boolean))];
    const selected = ids.map(id => records.find(row => row.event.id === id && row.lang === edition.value));
    const [start, end] = season(range.value);
    const unit = tr("Views per day", "Kunjungan per hari");
    const opts = { start, end, title: tr("Event comparison", "Perbandingan peristiwa"), unit };
    link(root!, "[data-share]").href = replaceQuery({
      a: ids[0] ?? "", b: ids[1] ?? "", c: ids[2] ?? "", edition: edition.value, window: range.value,
    });
    if (view) view.show([], opts, "Wikimedia Analytics", "");
    const sources = part(root!, "[data-sources]");
    sources.replaceChildren();
    const comparison = part(root!, "[data-comparison]");
    const pair = selected.slice(0, 2);
    if (ids.length === 2 && pair.every(row => row?.metric.status === "observed" && row.metric.half_days !== null)) {
      const [a, b] = pair as SeriesInfo[];
      const x = a.metric.half_days!, y = b.metric.half_days!;
      comparison.textContent = x === y
        ? tr(`Both articles reached half the spike ${x} days after their peaks.`, `Keduanya mencapai separuh lonjakan dalam ${x} hari setelah puncak.`)
        : tr(`For the article ${a.title}, the half-drop was recorded after ${x} days. For ${b.title}, after ${y} days.`, `Pada artikel ${a.title}, penurunan separuh tercatat setelah ${x} hari. Pada artikel ${b.title}, setelah ${y} hari.`);
    } else comparison.textContent = ids.length > 2 ? tr("Each result is shown separately; no ranking is implied.", "Setiap hasil ditampilkan terpisah tanpa peringkat.") : tr("These results cannot yet be compared in days.", "Hasil ini belum dapat dibandingkan dalam hari.");
    button(root!, "[data-retry]").hidden = true;
    const eligible = selected.filter((row): row is SeriesInfo => Boolean(row?.n));
    selected.forEach((row, index) => {
      const source = element("li");
      const title = row ? shortLabel(row.event) : cases.find(control => control.value === ids[index])?.selectedOptions[0]?.text;
      addLink(source, title ?? ids[index], `${tr("/", "/id/")}event/${ids[index]}/?edition=${edition.value}`);
      source.append(" · ", describeAttention(row, localized() ? "id" : "en"));
      sources.append(source);
    });
    if (!disclosure.open) return;
    const chart = await getView();
    if (ticket !== request || !disclosure.open) return;
    chart.show([], opts, "Wikimedia Analytics", tr("Loading observations…", "Memuat pengamatan…"));
    try {
      const rows = await Promise.all(eligible.map(loadSeries));
      if (ticket !== request) return;
      const curves = rows.map(row => ({ label: shortLabel(row.event), values: row.views.slice(start + 90, end + 91) }));
      const notices = [];
      if (ids.length < chosen.filter(Boolean).length) notices.push(tr("Duplicate choices are shown once.", "Pilihan duplikat ditampilkan sekali."));
      if (eligible.length !== ids.length) notices.push(tr("Some selections lack a series or a qualified peak for these units.", "Sebagian pilihan tidak memiliki seri atau puncak yang layak bagi satuan ini."));
      if (!curves.length) notices.push(tr("Choose another event, edition, or unit.", "Pilih peristiwa, edisi, atau satuan lain."));
      chart.show(curves, opts, `Wikimedia Analytics · ${[...new Set(rows.map(row => row.version))].join(", ")}`,
        [`${tr("Day zero marks the event date", "Hari nol menandai tanggal peristiwa")} · ${unit}.`, ...notices].join(" "));
    } catch {
      if (ticket === request) { chart.show([], opts, "Wikimedia Analytics", tr("Could not load the comparison. Try again.", "Perbandingan gagal dimuat. Coba lagi.")); button(root!, "[data-retry]").hidden = false; }
    }
  }
  [edition, range, ...cases].forEach(control => { control.onchange = () => void update(); });
  disclosure.addEventListener("toggle", () => { if (disclosure.open) void update(); else request++; });
  button(root, "[data-retry]").onclick = () => void update();
  if (!isEdition(edition.value)) edition.value = "en";
  await update();
}
