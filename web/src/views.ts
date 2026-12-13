import type { EventInfo, Metric, SeriesData, SeriesInfo } from "./catalog";
import type { Curve, LineOptions } from "./charts";
import { readJournal, removeComparePreset, saveComparePreset, storageAvailable, toggleMark } from "./journal";

type Fits = {
  fits: { event: string; edition: string; primary: {
    start?: number; actual?: number[];
    models: Record<string, { fitted: number[] | null; half_days: number | null; mae: number | null; boundary: boolean }>;
  } }[];
};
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
const missing = () => tr("Unavailable", "Tidak tersedia");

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
  if (row.path === "/data/pilot.json") {
    const { series } = await loadJSON<{ series: SeriesData[] }>(row.path);
    const match = series.find(item => item.event.id === row.event.id && item.lang === row.lang);
    if (!match) throw new Error("Missing pilot series");
    return { ...row, views: match.views };
  }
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
    const query = String(params.get("query") ?? "").trim().toLocaleLowerCase();
    visible = cards.filter(card => {
      const { category, scope, date, search, editions } = card.dataset;
      const match = (!params.get("category") || params.get("category") === category)
        && (!params.get("scope") || params.get("scope") === scope)
        && (!params.get("year") || params.get("year") === date?.slice(0, 4))
        && (!edition.value || editions?.split(" ").includes(edition.value))
        && (!query || search?.toLocaleLowerCase().includes(query));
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
    replaceQuery({ edition: edition.value });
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
  const { lineChart, exportChart } = await import("./charts");
  const panel = part(root, "[data-chart-panel]");
  const plot = part(panel, "[data-plot]");
  const slider = panel.querySelector<HTMLInputElement>("[data-day]")!;
  const body = part(panel, "tbody");
  const head = part(panel, "thead");
  const key = part(panel, "[data-legend]");
  const previous = button(panel, "[data-prev]");
  const next = button(panel, "[data-next]");
  const exports = [...panel.querySelectorAll<HTMLButtonElement>("[data-export]")];
  const live = panel.querySelector<HTMLElement>("[data-day-live]");
  let page = 0;
  let curves: Curve[] = [];
  let opts: LineOptions = { start: -7, end: 30, title: "", unit: "" };
  let provenance = "";
  let calendar: string | undefined;
  let changeCursor = (_day: number) => {};

  function move(day: number) {
    slider.value = String(day);
    const value = [
      calendar ? dayDate(calendar, day) : tr("Day", "Hari"),
      String(day), ...curves.map(curve => `${curve.label} ${number(curve.values[day - opts.start])}`),
    ].join(" · ");
    setText(panel, "[data-day-value]", value);
    if (live) live.textContent = value;
    slider.setAttribute("aria-valuetext", value);
  }

  function draw() {
    if (!curves.length) return;
    ({ track: changeCursor } = lineChart(plot, curves, { ...opts, cursor: +slider.value, onDay: move }));
  }

  function table() {
    const perPage = 40;
    const start = opts.start + page * perPage;
    const end = Math.min(start + perPage - 1, opts.end);
    const nodes = [];
    for (let day = start; day <= end; day++) {
      const row = element("tr");
      if (calendar) row.append(element("td", dayDate(calendar, day)));
      row.append(element("td", String(day)));
      curves.forEach(curve => row.append(element("td", number(curve.values[day - opts.start]))));
      nodes.push(row);
    }
    body.replaceChildren(...nodes);
    previous.disabled = page === 0;
    next.disabled = end >= opts.end;
    setText(panel, "[data-page-description]", `${tr("Days", "Hari")} ${start}…${end}`);
  }

  const details = part(panel, "[data-rows]") as HTMLDetailsElement;
  details.ontoggle = () => { if (details.open && curves.length) table(); };
  previous.onclick = () => { page--; table(); };
  next.onclick = () => { page++; table(); };
  slider.oninput = () => { changeCursor(+slider.value); move(+slider.value); };
  exports.forEach(control => {
    control.disabled = true;
    control.onclick = async () => {
      const svg = plot.querySelector("svg");
      if (!svg) return;
      try {
        await exportChart(svg, control.dataset.export ?? "svg", opts.title, provenance, opts.unit);
      } catch {
        setText(panel, "[data-chart-status]", tr("Unable to export the chart. The data table remains available.", "Grafik gagal diekspor. Tabel data tetap tersedia."));
      }
    };
  });
  new ResizeObserver(draw).observe(plot);
  return {
    show(lines: Curve[], options: LineOptions, source: string, message: string, date?: string) {
      curves = lines;
      opts = options;
      provenance = source;
      calendar = date;
      page = 0;
      plot.replaceChildren();
      body.replaceChildren();
      key.replaceChildren(...curves.map(curve => element("li", curve.label)));
      const headings = [...(date ? [tr("Date (UTC)", "Tanggal (UTC)")] : []), tr("Relative day", "Hari relatif"), ...curves.map(curve => curve.label)];
      const row = element("tr");
      headings.forEach(label => {
        const th = element("th", label);
        th.scope = "col";
        row.append(th);
      });
      head.replaceChildren(row);
      slider.min = String(opts.start);
      slider.max = String(opts.end);
      slider.disabled = lines.length === 0;
      exports.forEach(control => { control.disabled = !lines.length; });
      details.hidden = !lines.length;
      setText(panel, "[data-chart-status]", message);
      if (lines.length) {
        move(Math.max(opts.start, Math.min(0, opts.end)));
        draw();
        if (details.open) table();
      } else setText(panel, "[data-day-value]", "");
      if (!lines.length && live) live.textContent = "";
    },
  };
}

function describeMetric(metric: Metric) {
  if (metric.half_days !== null) return tr("Measured crossing", "Penurunan terukur") + ` · ${number(metric.half_days)} ${tr("days after the peak", "hari sesudah puncak")}`;
  const messages: Record<string, string> = {
    weak_signal: tr("The peak is weak compared with baseline variability.", "Puncak lemah dibanding variasi baseline."),
    insufficient: tr("Insufficient observations for an estimate.", "Pengamatan belum cukup untuk estimasi."),
    gap: tr("Missing days interrupt the crossing calculation.", "Hari yang kosong menghambat perhitungan penurunan."),
    right_censored: tr("Follow-up ended before a crossing could be confirmed.", "Pengamatan berakhir sebelum penurunan terkonfirmasi."),
  };
  return messages[metric.status] ?? missing();
}

export async function initializeDetail() {
  const root = document.querySelector<HTMLElement>("[data-detail]");
  if (!root) return;
  const view = await chartPanel(root);
  const records = JSON.parse(root.dataset.series ?? "[]") as SeriesInfo[];
  const edition = field(root, "[data-edition]");
  const range = field(root, "[data-window]");
  const mode = field(root, "[data-mode]");
  const save = button(root, "[data-bookmark]");
  const feedback = root.querySelector<HTMLElement>("[data-journal-feedback]");
  const query = new URLSearchParams(location.search);
  for (const [control, key] of [[edition, "edition"], [range, "window"], [mode, "mode"]] as const) {
    selectIfAllowed(control, query.get(key));
  }
  let request = 0;
  const current = () => records.find(row => row.lang === edition.value)!;
  const updateSave = () => {
    const row = current();
    const saved = readJournal().marks.includes(row.event.id + "/" + row.lang);
    save.textContent = saved ? tr("Remove bookmark", "Hapus penanda") : tr("Bookmark", "Tandai");
    save.setAttribute("aria-pressed", String(saved));
    save.disabled = row.n === 0;
  };
  save.onclick = () => {
    const row = current();
    const key = row.event.id + "/" + row.lang;
    const wasSaved = readJournal().marks.includes(key);
    toggleMark(row.event.id + "/" + row.lang);
    updateSave();
    if (feedback) feedback.textContent = wasSaved
      ? tr("Bookmark removed from the local journal.", "Penanda dihapus dari jurnal lokal.")
      : tr("Bookmark saved to the local journal.", "Penanda disimpan ke jurnal lokal.");
    if (!storageAvailable()) save.title = tr("Changes last for this page.", "Perubahan berlaku selama halaman ini terbuka.");
  };
  async function update() {
    const ticket = ++request;
    const row = current();
    const m = row.metric;
    const [start, end] = season(range.value);
    const opts = { start, end, title: row.title ?? shortLabel(row.event), unit: tr("Views per day", "Kunjungan per hari"), threshold: m.threshold };
    const source = part(root!, "[data-series-source]");
    source.replaceChildren(element("span", `${row.version} · ${row.lang.toUpperCase()} · ${tr("Cutoff", "Cutoff")} ${row.cutoff} UTC`));
    if (row.title) {
      source.append(" · ");
      addLink(source, row.title, `https://${row.lang}.wikipedia.org/wiki/${encodeURIComponent(row.title.replaceAll(" ", "_"))}`);
    }
    if (row.api) {
      source.append(" · ");
      addLink(source, "Wikimedia Analytics API", row.api);
    }
    setText(root!, "[data-baseline]", number(m.baseline));
    setText(root!, "[data-peak]", number(m.peak));
    setText(root!, "[data-half]", number(m.half_days));
    setText(root!, "[data-echo]", m.echo_day == null ? "" : `${tr("Candidate rebound on", "Kandidat puncak susulan pada")} ${dayDate(row.event.date, m.echo_day)}. ${tr("A dated source is needed to attribute the cause.", "Atribusi penyebab memerlukan sumber bertanggal.")}`);
    setText(root!, "[data-fit]", "");
    const shared = replaceQuery({ edition: edition.value, window: range.value, mode: mode.value });
    link(root!, "[data-share]").href = shared;
    link(root!, "[data-series-download]").href = row.path;
    updateSave();
    const status = m.threshold == null ? describeMetric(m) : `${describeMetric(m)} · ${tr("Dashed threshold", "Ambang garis putus-putus")} ${number(m.threshold)}`;
    if (!row.n) {
      view.show([], opts, row.version, tr("No observations for this edition. Choose the other edition.", "Edisi ini tidak memiliki pengamatan. Pilih edisi lain."));
      return;
    }
    view.show([], opts, row.version, tr("Loading observations…", "Memuat pengamatan…"));
    try {
      const series = await loadSeries(row);
      if (ticket !== request) return;
      const lines = [{ label: tr("Observed", "Teramati"), values: series.views.slice(start + 90, end + 91) }];
      if (mode.value !== "daily") {
        const analysis = await loadJSON<Fits>(row.version === "pilot-v1" ? "/data/pilot-analysis.json" : "/data/extension-analysis.json");
        if (ticket !== request) return;
        const record = analysis.fits.find(fit => fit.event === row.event.id && fit.edition === row.lang)?.primary;
        const model = record?.models[mode.value];
        if (model?.fitted && record?.start != null) {
          const fitted = Array.from({ length: end - start + 1 }, (_, index) => model.fitted?.[start + index - record.start!] ?? null);
          lines.push({ label: tr("Fitted curve", "Kurva model"), values: fitted });
          const residuals = (record.actual ?? []).map((value, index) => value - model.fitted![index]);
          const min = Math.min(0, ...residuals), max = Math.max(0, ...residuals);
          setText(root!, "[data-fit]", `${tr("Modeled half-life", "Waktu paruh model")} ${number(model.half_days)} ${tr("days", "hari")} · MAE ${number(model.mae)} · ${tr("Residual range", "Rentang residu")} ${number(min)}…${number(max)}. ${model.boundary ? tr("Fit reached a parameter bound.", "Model mencapai batas parameter.") : ""}`);
        } else setText(root!, "[data-fit]", tr("This model has no eligible fit for the selected series.", "Model ini tidak memiliki hasil yang layak untuk seri terpilih."));
      }
      view.show(lines, opts, `Wikimedia Analytics · ${row.version} · ${row.event.date}`, status, row.event.date);
    } catch {
      if (ticket === request) view.show([], opts, row.version, tr("Could not load data. Change the edition or use the source links.", "Data gagal dimuat. Ganti edisi atau gunakan tautan sumber."));
    }
  }
  [edition, range, mode].forEach(control => { control.onchange = () => void update(); });
  await update();
}

export async function initializeCompare() {
  const root = document.querySelector<HTMLElement>("[data-compare]");
  if (!root) return;
  const view = await chartPanel(root);
  const records = JSON.parse(root.dataset.series ?? "[]") as SeriesInfo[];
  const edition = field(root, "[data-edition]");
  const range = field(root, "[data-window]");
  const mode = field(root, "[data-mode]");
  const cases = [...root.querySelectorAll<HTMLSelectElement>("[data-case]")];
  const presetName = root.querySelector<HTMLInputElement>("[data-preset-name]");
  const savePreset = root.querySelector<HTMLButtonElement>("[data-save-preset]");
  const presetStatus = root.querySelector<HTMLElement>("[data-preset-status]");
  const presetList = root.querySelector<HTMLElement>("[data-preset-list]");
  const query = new URLSearchParams(location.search);
  for (const [control, key] of [[edition, "edition"], [range, "window"], [mode, "mode"], ...cases.map((control, index) => [control, ["a", "b", "c"][index]] as const)] as const) {
    selectIfAllowed(control, query.get(key));
  }
  let request = 0;
  function applyPreset(values: { cases: [string, string?, string?]; edition: "en" | "id"; window: "short" | "all"; mode: "raw" | "excess" }) {
    [0, 1, 2].forEach(index => {
      selectIfAllowed(cases[index], values.cases[index] ?? "");
      if (!values.cases[index]) cases[index].value = "";
    });
    selectIfAllowed(edition, values.edition);
    selectIfAllowed(range, values.window);
    selectIfAllowed(mode, values.mode);
    void update();
  }
  function renderPresets() {
    if (!presetList) return;
    const presets = readJournal().comparePresets;
    if (!presets.length) {
      presetList.replaceChildren();
      return;
    }
    const items = presets.map(preset => {
      const row = element("li");
      const load = element("button", preset.name);
      load.setAttribute("type", "button");
      load.onclick = () => {
        applyPreset(preset);
        if (presetStatus) presetStatus.textContent = tr("Preset loaded.", "Preset diterapkan.");
      };
      const remove = element("button", tr("Remove", "Hapus"));
      remove.setAttribute("type", "button");
      remove.setAttribute("aria-label", tr("Remove ", "Hapus ") + preset.name);
      remove.onclick = () => {
        removeComparePreset(preset.id);
        renderPresets();
        if (presetStatus) presetStatus.textContent = tr("Preset removed.", "Preset dihapus.");
      };
      const label = element("span", `${preset.edition.toUpperCase()} · ${preset.window === "all" ? "-90…+365" : "-7…+30"} · ${preset.mode === "excess" ? tr("Percent", "Persen") : tr("Views", "Kunjungan")}`);
      row.append(load, label, remove);
      return row;
    });
    presetList.replaceChildren(...items);
  }
  async function update() {
    const ticket = ++request;
    const chosen = cases.map(control => control.value);
    const ids = [...new Set(chosen.filter(Boolean))];
    const selected = ids.map(id => records.find(row => row.event.id === id && row.lang === edition.value));
    const [start, end] = season(range.value);
    const percent = mode.value === "excess";
    const unit = percent ? tr("Percent excess", "Persen lonjakan") : tr("Views per day", "Kunjungan per hari");
    const opts = { start, end, title: tr("Event comparison", "Perbandingan peristiwa"), unit };
    link(root!, "[data-share]").href = replaceQuery({
      a: ids[0] ?? "", b: ids[1] ?? "", c: ids[2] ?? "", edition: edition.value, window: range.value, mode: mode.value,
    });
    view.show([], opts, "Wikimedia Analytics", tr("Loading observations…", "Memuat pengamatan…"));
    const sources = part(root!, "[data-sources]");
    sources.replaceChildren();
    const eligible = selected.filter((row): row is SeriesInfo => Boolean(row && (!percent || row.metric.threshold != null)));
    try {
      const rows = await Promise.all(eligible.map(loadSeries));
      if (ticket !== request) return;
      rows.forEach(row => {
        const source = element("li");
        addLink(source, shortLabel(row.event), `${tr("/", "/id/")}event/${row.event.id}/?edition=${row.lang}`);
        source.append(` · ${row.lang.toUpperCase()} · ${row.version} · ${row.event.date}`);
        sources.append(source);
      });
      const curves = rows.map(row => {
        const m = row.metric;
        return {
          label: shortLabel(row.event),
          values: row.views.slice(start + 90, end + 91).map(value =>
            value === null || !percent ? value : 100 * (value - m.baseline!) / (m.peak! - m.baseline!)),
        };
      });
      const notices = [];
      if (ids.length < chosen.filter(Boolean).length) notices.push(tr("Duplicate choices are shown once.", "Pilihan duplikat ditampilkan sekali."));
      if (eligible.length !== ids.length) notices.push(tr("Some selections lack a series or a qualified peak for these units.", "Sebagian pilihan tidak memiliki seri atau puncak yang layak bagi satuan ini."));
      if (!curves.length) notices.push(tr("Choose another event, edition, or unit.", "Pilih peristiwa, edisi, atau satuan lain."));
      view.show(curves, opts, `Wikimedia Analytics · ${[...new Set(rows.map(row => row.version))].join(", ")}`,
        [`${tr("Day zero is the anchor", "Hari nol adalah jangkar")} · ${unit}.`, ...notices].join(" "));
    } catch {
      if (ticket === request) view.show([], opts, "Wikimedia Analytics", tr("Could not load the comparison. Change a selection to retry.", "Perbandingan gagal dimuat. Ubah pilihan untuk mencoba lagi."));
    }
  }
  savePreset?.addEventListener("click", () => {
    const selected = [...new Set(cases.map(control => control.value).filter(Boolean))] as string[];
    if (!selected.length) {
      if (presetStatus) presetStatus.textContent = tr("Choose at least one event before saving a preset.", "Pilih minimal satu peristiwa sebelum menyimpan preset.");
      return;
    }
    const name = presetName?.value.trim()
      || selected.map(id => records.find(row => row.event.id === id)?.event).filter(Boolean).slice(0, 2).map(event => shortLabel(event!)).join(" + ")
      || tr("Comparison preset", "Preset perbandingan");
    const saved = saveComparePreset({
      name,
      cases: [selected[0], selected[1], selected[2]],
      edition: edition.value === "id" ? "id" : "en",
      window: range.value === "all" ? "all" : "short",
      mode: mode.value === "excess" ? "excess" : "raw",
    });
    if (!saved) {
      if (presetStatus) presetStatus.textContent = tr("Preset could not be saved.", "Preset gagal disimpan.");
      return;
    }
    if (presetName) presetName.value = "";
    renderPresets();
    if (presetStatus) presetStatus.textContent = tr("Preset saved in this browser.", "Preset tersimpan di peramban ini.");
  });
  [edition, range, mode, ...cases].forEach(control => { control.onchange = () => void update(); });
  if (!isEdition(edition.value)) edition.value = "en";
  window.addEventListener("storage", renderPresets);
  renderPresets();
  await update();
}
