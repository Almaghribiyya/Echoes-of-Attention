import {
  select,
  scaleLinear,
  line,
  max,
  axisLeft,
  axisBottom,
  format,
  pointer,
} from "d3";
import { clearJournal, readJournal, storageAvailable, storeJournal } from "./journal";
type Row = {
  event: {
    id: string;
    en: string;
    id_label: string;
    date: string;
    source: string;
    qid: string;
  };
  title: string;
  api: string;
  lang: string;
  views: (number | null)[];
  metric: {
    baseline: number | null;
    peak: number | null;
    threshold: number | null;
    half_days: number | null;
    status: string;
    peak_day: number | null;
  };
};
const words: Record<string, [string, string]> = {
  tag: ["How long does the world remember?", "Berapa lama dunia mengingat?"],
  explore: ["Explore", "Jelajahi"],
  kicker: [
    "Observation 01  /  The 2024 eclipse",
    "Pengamatan 01  /  Gerhana 2024",
  ],
  fig: ["Plate I  /  The observatory", "Gambar I  /  Observatorium"],
  pilot: [
    "Pilot  ·  06 events / 12 series",
    "Data percontohan  ·  06 peristiwa / 12 seri",
  ],
  event: ["Event", "Peristiwa"],
  edition: ["Wikipedia edition", "Edisi Wikipedia"],
  range: ["Days around event", "Hari relatif ke peristiwa"],
  normal: ["Daily baseline", "Kunjungan normal"],
  top: ["Peak views", "Puncak kunjungan"],
  half: ["Half-life", "Waktu paruh"],
  save: ["Bookmark", "Tandai"],
  saved: ["Remove bookmark", "Hapus penanda"],
  dict: ["Dictionary", "Kamus data"],
  date: ["Date (UTC)", "Tanggal (UTC)"],
  table: ["View as table", "Tampilkan tabel"],
  views: ["Views", "Kunjungan"],
  offset: ["Day", "Hari"],
  method: ["How we measure attention", "Cara kami mengukur perhatian"],
  journal: ["Observation journal", "Jurnal pengamatan"],
  reset: ["Clear journal", "Hapus isi jurnal"],
  about: [
    "We count Wikipedia page views, a proxy for attention. Editions refer to article languages. The baseline is the median from day −90 to −8. We take the earliest maximum from −1 to +7, then find the first of three consecutive days at or below the midpoint between baseline and peak. The six cases are illustrative. Events may overlap.",
    "Kami menggunakan kunjungan halaman Wikipedia sebagai indikator perhatian. Edisi mengacu pada bahasa artikel. Tingkat normal memakai median hari −90 sampai −8. Kami mencari puncak pertama dari hari −1 sampai +7, lalu mencari awal dari tiga hari berturut-turut di bawah atau tepat pada titik tengah antara kondisi normal dan puncak. Enam kasus ini hanya contoh. Peristiwa bisa tumpang tindih.",
  ],
  theme: ["Dark mode", "Mode gelap"],
  nosave: [
    "Storage unavailable. Changes last until this page closes.",
    "Penyimpanan tidak tersedia. Perubahan hanya berlaku selama halaman ini terbuka.",
  ],
};
const el = (id: string) => document.getElementById(id)!;
const field = (id: string) => el(id) as HTMLSelectElement;
const s = el("scrub") as HTMLInputElement;
const t = (id: string, value: string) => (el(id).textContent = value);
const ui = { id: document.documentElement.lang === "id" };
const tr = (en: string, id: string) => (ui.id ? id : en);
const word = (k: string) => tr(...words[k]);
const num = (x: number | null) =>
  x === null ? "—" : x.toLocaleString(ui.id ? "id-ID" : "en-US");
const days = (n: number) => num(n) + tr(n === 1 ? " day" : " days", " hari");
const dLabel = (k: number) => (k > 0 ? "+" + k : String(k));
const mem = readJournal();
function store() {
  storeJournal(mem);
}
function link(href: string, label: string) {
  const a = document.createElement("a");
  a.href = href;
  if (href.startsWith("data:text/csv") || href.endsWith("/metrics.csv"))
    a.download = "metrics.csv";
  a.textContent = label;
  return a;
}
function date(r: Row, k: number) {
  return new Date(Date.parse(r.event.date) + k * 86400000)
    .toISOString()
    .slice(0, 10);
}
async function start() {
  const result = await fetch("/data/pilot.json");
  if (!result.ok) throw Error();
  const rows: Row[] = (await result.json()).series;
  const eclipse = rows.find(row => row.event.id === "eclipse" && row.lang === "en")!;
  const eclipseMetric = eclipse.metric;
  const observedDays = eclipseMetric.half_days!;
  const crossing = eclipseMetric.peak_day! + observedDays;
  const localeDate = (value: string) => new Intl.DateTimeFormat(tr("en-GB", "id-ID"), {
    day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  }).format(new Date(value));
  const label = (r: Row) => tr(r.event.en, r.event.id_label);
  const topic = field("topic"),
    edition = field("edition"),
    range = field("range");
  const publicURL = location.protocol === "http:" || location.protocol === "https:";
  const previousEdition = new URLSearchParams(location.search).get("edition");
  if (previousEdition === "en" || previousEdition === "id") edition.value = previousEdition;
  const key = (r: Row) => r.event.id + "/" + r.lang;
  const row = () =>
    rows.find((r) => r.event.id === topic.value && r.lang === edition.value)!;
  const plot = select<SVGSVGElement, unknown>("#plot");
  const x = scaleLinear(),
    y = scaleLinear();
  const bounds = (): [number, number] =>
    range.value === "short" ? [-7, 30] : [-90, 365];
  function draw() {
    const r = row(),
      [lo, hi] = bounds(),
      m = r.metric;
    const w = el("plot").clientWidth,
      h = el("plot").clientHeight;
    const values = Array.from({ length: hi - lo + 1 }, (_, i) => i + lo);
    x.domain([lo, hi]).range([46, w - 12]);
    y.domain([0, max(values, (k) => r.views[k + 90] || 0) || 1])
      .nice(4)
      .range([h - 29, 15]);
    plot.selectAll("*").remove();
    const layer = () => plot.append("g");
    layer()
      .attr("transform", "translate(46,0)")
      .call(
        axisLeft(y)
          .ticks(4)
          .tickFormat(format("~s"))
          .tickSize(0)
          .tickPadding(8),
      );
    layer()
      .attr("transform", "translate(0," + (h - 29) + ")")
      .call(
        axisBottom(x)
          .ticks(w < 430 ? 4 : 9)
          .tickPadding(5),
      );
    if (m.threshold !== null)
      plot
        .append("line")
        .attr("x1", 46)
        .attr("x2", w - 12)
        .attr("y1", y(m.threshold))
        .attr("y2", y(m.threshold))
        .attr("stroke", "var(--accent)")
        .attr("stroke-dasharray", "5 4");
    plot
      .append("path")
      .datum(values)
      .attr(
        "d",
        line<number>()
          .defined((k) => r.views[k + 90] != null)
          .x((k) => x(k))
          .y((k) => y(r.views[k + 90]!)),
      )
      .attr("fill", "none")
      .attr("stroke", "currentColor")
      .attr("stroke-width", 2.2);
    plot
      .append("line")
      .attr("class", "pointer")
      .attr("y1", 16)
      .attr("y2", h - 29)
      .attr("stroke", "var(--muted)")
      .attr("stroke-dasharray", "2 3");
    plot.append("circle").attr("r", 5).attr("fill", "var(--accent)");
    plot.on("pointerdown pointermove", (e: PointerEvent) => {
      if (e.type === "pointermove" && e.pointerType !== "mouse" && !e.buttons)
        return;
      s.value = String(Math.round(x.invert(pointer(e, el("plot"))[0])));
      move();
    });
    move();
  }
  function move() {
    const r = row(),
      k = Number(s.value),
      v = r.views[k + 90];
    plot
      .select("circle")
      .attr("cx", x(k))
      .attr("cy", y(v || 0))
      .attr("opacity", v == null ? 0 : 1);
    plot.select(".pointer").attr("x1", x(k)).attr("x2", x(k));
    const msg =
      date(r, k) +
      " (" +
      dLabel(k) +
      ") · " +
      num(v) +
      " " +
      word("views").toLowerCase();
    t("day", msg);
    s.setAttribute("aria-valuetext", msg);
  }
  function journal() {
    const r = row(),
      saved = mem.marks.includes(key(r));
    t("save", word(saved ? "saved" : "save"));
    el("save").setAttribute("aria-pressed", String(saved));
    const b = el("book");
    b.replaceChildren();
    for (const v of rows.filter((z) => mem.marks.includes(key(z)))) {
      const btn = document.createElement("button");
      btn.textContent = label(v) + " · " + v.lang.toUpperCase();
      btn.onclick = () => {
        topic.value = v.event.id;
        edition.value = v.lang;
        render();
        el("explore").scrollIntoView();
      };
      b.append(btn);
    }
    if (mem.guess) {
      const p = document.createElement("p");
      p.textContent =
        tr("Eclipse · your guess ", "Gerhana · tebakan Anda ") +
        days(mem.guess) +
        tr(" · observed ", " · hasil ") + days(observedDays);
      b.append(p);
    }
    if (!b.childNodes.length)
      b.append(tr("No entries yet. ", "Belum ada catatan. "));
    if (!storageAvailable()) b.append(word("nosave"));
  }
  function answer() {
    document.querySelectorAll<HTMLButtonElement>("[data-days]").forEach((b) => {
      b.textContent = days(Number(b.dataset.days));
      b.setAttribute(
        "aria-pressed",
        String(mem.guess === Number(b.dataset.days)),
      );
    });
    t(
      "reply",
      mem.guess
        ? (mem.guess === observedDays
            ? tr("Correct. ", "Tepat. ")
            : tr(`It took ${days(observedDays)}. `, `Durasinya ${days(observedDays)}. `)) +
            tr(
              `On ${localeDate(date(eclipse, crossing))}, views fell to ${num(eclipse.views[crossing + 90])}, below the threshold of ${num(eclipseMetric.threshold)}.`,
              `Pada ${localeDate(date(eclipse, crossing))}, kunjungan turun ke ${num(eclipse.views[crossing + 90])}, di bawah ambang ${num(eclipseMetric.threshold)}.`,
            )
        : "",
    );
  }
  function render() {
    const r = row(),
      m = r.metric,
      [lo, hi] = bounds();
    s.min = String(lo);
    s.max = String(hi);
    s.value = "0";
    s.setAttribute("aria-label", word("offset"));
    el("source").replaceChildren(
      link(
        "https://" +
          r.lang +
          ".wikipedia.org/wiki/" +
          encodeURIComponent(r.title.replaceAll(" ", "_")),
        r.title,
      ),
      " · ",
      r.event.date,
      " · ",
      link(r.event.source, tr("Event source", "Sumber peristiwa")),
    );
    t("base", num(m.baseline));
    t("peak", num(m.peak));
    t("half", m.half_days === null ? "—" : days(m.half_days));
    t(
      "summary",
      word("views") +
        " · " +
        dLabel(lo) +
        " … " +
        dLabel(hi) +
        " · " +
        tr("day 0 = event date", "hari 0 = tanggal peristiwa") +
        (m.threshold !== null
          ? tr(
              " · dashed line = threshold ",
              " · garis putus-putus = ambang ",
            ) + num(m.threshold)
          : ""),
    );
    t(
      "meaning",
      m.half_days !== null
        ? tr(
            "The first sustained crossing came ",
            "Penurunan bertahan mulai ",
          ) +
            days(m.half_days) +
            tr(" after the local peak.", " setelah puncak lokal.")
        : m.status === "weak_signal"
          ? tr(
              "The rise was too small relative to baseline variability to estimate a half-life.",
              "Lonjakan terlalu kecil dibanding variasi normal untuk mengestimasi waktu paruh.",
            )
          : tr("Insufficient follow-up.", "Pengamatan belum memadai."),
    );
    el("links").replaceChildren(
      link(r.api, "Wikimedia API"),
      " · ",
      link("https://www.wikidata.org/wiki/" + r.event.qid, "Wikidata"),
      " · ",
      link("/data/metrics.csv", "CSV · " + word("half")),
    );
    const table = document.querySelector("tbody")!;
    table.replaceChildren();
    for (let i = lo; i <= hi; i++) {
      const line = table.insertRow();
      for (const v of [date(r, i), dLabel(i), num(r.views[i + 90])])
        line.insertCell().textContent = v;
    }
    draw();
    journal();
  }
  function translate() {
    document.documentElement.lang = ui.id ? "id" : "en";
    const prefix = ui.id ? "/id/" : "/";
    if (publicURL) {
      const query = new URLSearchParams();
      if (edition.value !== "en") query.set("edition", edition.value);
      history.replaceState(null, "", prefix + (query.size ? "?" + query : "") + location.hash);
    }
    if (publicURL) {
      document.querySelectorAll<HTMLAnchorElement>("a[data-path]").forEach(anchor => {
        const segment = anchor.dataset.path || "";
        anchor.href = prefix + (segment ? segment + "/" : "") + (anchor.dataset.routeQuery ?? "");
      });
    }
    document
      .querySelectorAll<HTMLElement>("[data-i]")
      .forEach((e) => (e.textContent = word(e.dataset.i!)));
    t("lang", tr("ID", "EN"));
    el("lang").setAttribute("aria-label", tr("Bahasa Indonesia", "English"));
    el("theme").setAttribute("aria-label", word("theme"));
    const prev = topic.value;
    topic.replaceChildren(
      ...rows
        .filter((r) => r.lang === "en")
        .map((r) => new Option(label(r), r.event.id)),
    );
    if (prev) topic.value = prev;
    t("lead", tr(
      `On ${localeDate(eclipse.event.date)}, the English Wikipedia article about solar eclipses drew ${num(eclipseMetric.peak)} views. How long before the spike above normal fell by half?`,
      `Pada ${localeDate(eclipse.event.date)}, artikel gerhana Matahari di Wikipedia Inggris dibuka ${num(eclipseMetric.peak)} kali. Berapa lama hingga lonjakan di atas tingkat normal menyusut separuh?`,
    ));
    answer();
    render();
  }
  el("lang").onclick = () => {
    ui.id = !ui.id;
    translate();
  };
  el("theme").onclick = () =>
    el("theme").setAttribute(
      "aria-pressed",
      String(document.documentElement.classList.toggle("dark")),
    );
  for (const f of [topic, range, edition]) f.onchange = render;
  s.oninput = move;
  el("options")
    .querySelectorAll("button")
    .forEach(
      (b) =>
        (b.onclick = () => {
          mem.guess = Number(b.dataset.days);
          mem.results.guess = { value: mem.guess, unit: "days" };
          store();
          answer();
          journal();
        }),
    );
  el("save").onclick = () => {
    const k = key(row());
    mem.marks = mem.marks.includes(k)
      ? mem.marks.filter((a) => a !== k)
      : [...mem.marks, k];
    store();
    journal();
  };
  el("reset").onclick = () => {
    mem.marks = [];
    mem.guess = 0;
    mem.results = {};
    clearJournal();
    journal();
    answer();
  };
  translate();
  new ResizeObserver(draw).observe(el("plot"));
}
start().catch((err) => {
  console.error(err);
  t("meaning", "Data unavailable. / Data tidak tersedia.");
});
