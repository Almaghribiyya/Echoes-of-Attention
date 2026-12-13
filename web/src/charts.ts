import { axisBottom, axisLeft, line, scaleLinear, select } from "d3";

export interface Curve {
  label: string;
  values: (number | null)[];
}
export interface LineOptions {
  start: number;
  end: number;
  title: string;
  unit: string;
  cursor?: number;
  eventMarker?: string;
  peakMarker?: { day: number; value: number; label: string };
  threshold?: number | null;
  sharedMax?: number;
  onDay?: (day: number) => void;
}
const DASHES = ["", "6 4", "2 4"];
const COLORS = ["var(--green)", "var(--accent)", "var(--ink)"];

export function lineChart(container: HTMLElement, curves: Curve[], options: LineOptions) {
  container.replaceChildren();
  const { start, end, unit, title, onDay } = options;
  const width = Math.max(container.clientWidth, 232);
  const height = container.classList.contains("sparkline") ? 114 : 285;
  const left = width < 360 ? 37 : 53;
  const bottom = height - 29;
  const visual = select(container).append("svg").attr("viewBox", `0 0 ${width} ${height}`)
    .attr("role", "img").attr("aria-label", `${title} · ${unit}`);
  visual.append("title").text(`${title} · ${unit}`);
  const x = scaleLinear().domain([start, end]).range([left, width - 13]);
  const values = curves.flatMap(curve => curve.values.filter((value): value is number => value !== null));
  if (options.threshold != null) values.push(options.threshold);
  const low = Math.min(0, ...values);
  const high = Math.max(low + 1, ...values, options.sharedMax ?? 0);
  const y = scaleLinear().domain([low, high]).nice().range([bottom, 12]);
  visual.append("g").attr("transform", `translate(0,${bottom})`)
    .call(axisBottom(x).ticks(width < 400 ? 4 : 8).tickSizeOuter(0));
  visual.append("g").attr("transform", `translate(${left},0)`)
    .call(axisLeft(y).ticks(height < 140 ? 2 : 4, "~s").tickSizeOuter(0));
  if (options.threshold != null) {
    visual.append("line").attr("x1", left).attr("x2", width - 13)
      .attr("y1", y(options.threshold)).attr("y2", y(options.threshold))
      .attr("stroke", "var(--accent)").attr("stroke-dasharray", "5 5");
  }
  curves.forEach((curve, index) => {
    visual.append("path").datum(curve.values)
      .attr("d", line<number | null>().defined(value => value != null)
        .x((_, day) => x(start + day)).y(value => y(value!)))
      .attr("fill", "none").attr("stroke", COLORS[index % COLORS.length])
      .attr("stroke-width", 2).attr("stroke-dasharray", DASHES[index % DASHES.length]);
  });
  if (options.eventMarker && start <= 0 && end >= 0) {
    visual.append("line").attr("x1", x(0)).attr("x2", x(0)).attr("y1", 12).attr("y2", bottom)
      .attr("stroke", "var(--ink)").attr("stroke-dasharray", "2 5").append("title").text(options.eventMarker);
  }
  const peak = options.peakMarker;
  if (peak && peak.day >= start && peak.day <= end) {
    visual.append("circle").attr("cx", x(peak.day)).attr("cy", y(peak.value)).attr("r", 6)
      .attr("fill", "var(--card)").attr("stroke", "var(--accent)").attr("stroke-width", 2).append("title").text(peak.label);
  }
  if (options.cursor !== undefined) {
    const cursor = visual.append("line").attr("y1", 11).attr("y2", bottom)
      .attr("stroke", "var(--muted)").attr("stroke-dasharray", "3 4");
    const marks = visual.selectAll<SVGCircleElement, Curve>("circle.chart-cursor-mark").data(curves).join("circle").attr("class", "chart-cursor-mark")
      .attr("r", 4).attr("fill", (_, index) => COLORS[index % COLORS.length]);
    let activeDay = options.cursor;
    const track = (day: number) => {
      activeDay = day;
      cursor.attr("x1", x(day)).attr("x2", x(day));
      marks.attr("cx", x(day)).attr("cy", row => y(row.values[day - start] ?? 0))
        .attr("visibility", row => row.values[day - start] == null ? "hidden" : "visible");
    };
    track(options.cursor);
    if (onDay) {
      visual.attr("tabindex", "0").attr("aria-keyshortcuts", "ArrowLeft ArrowRight ArrowUp ArrowDown Home End PageUp PageDown");
      visual.on("pointerdown pointermove", (event: PointerEvent) => {
        if (event.type === "pointermove" && event.pointerType !== "mouse" && !event.buttons) return;
        const bounds = visual.node()!.getBoundingClientRect();
        const day = Math.max(start, Math.min(end, Math.round(x.invert(event.clientX - bounds.left))));
        track(day);
        onDay(day);
      });
      visual.on("keydown", (event: KeyboardEvent) => {
        const step = event.key === "PageUp" || event.key === "PageDown" ? 7 : 1;
        const delta = event.key === "ArrowLeft" || event.key === "ArrowDown" || event.key === "PageDown" ? -step
          : event.key === "ArrowRight" || event.key === "ArrowUp" || event.key === "PageUp" ? step
          : event.key === "Home" ? start - activeDay
          : event.key === "End" ? end - activeDay
          : 0;
        if (!delta) return;
        event.preventDefault();
        const day = Math.max(start, Math.min(end, activeDay + delta));
        track(day);
        onDay(day);
      });
    }
    return { track };
  }
  return { track: (_day: number) => {} };
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportChart(svg: SVGSVGElement, format: string, title: string, source: string, unit: string) {
  const svgNS = "http://www.w3.org/2000/svg";
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const [, , chartWidth, chartHeight] = (svg.getAttribute("viewBox") ?? "0 0 640 280").split(" ").map(Number);
  const width = Math.max(640, chartWidth);
  const header = 72;
  const height = chartHeight + header;
  const wrapper = document.createElementNS(svgNS, "svg");
  wrapper.setAttribute("width", String(width));
  wrapper.setAttribute("height", String(height));
  wrapper.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const surface = getComputedStyle(document.documentElement);
  const rect = document.createElementNS(svgNS, "rect");
  rect.setAttribute("width", String(width));
  rect.setAttribute("height", String(height));
  rect.setAttribute("fill", surface.getPropertyValue("--paper").trim());
  wrapper.append(rect);
  const headline = [title, unit, source];
  headline.forEach((line, index) => {
    const label = document.createElementNS(svgNS, "text");
    label.setAttribute("x", "14");
    label.setAttribute("y", String(20 + index * 18));
    label.setAttribute("font-size", index === 0 ? "15" : "12");
    label.setAttribute("font-family", "sans-serif");
    label.setAttribute("fill", surface.getPropertyValue("--ink").trim());
    label.textContent = line;
    wrapper.append(label);
  });
  const original = [...svg.querySelectorAll("*")];
  copy.querySelectorAll("*").forEach((node, index) => {
    const style = getComputedStyle(original[index]);
    for (const name of ["fill", "stroke", "color", "font-size", "stroke-width"]) {
      const value = style.getPropertyValue(name);
      if (value) node.setAttribute(name, value);
    }
    if (node.tagName === "text") node.setAttribute("font-family", "sans-serif");
  });
  copy.setAttribute("width", String(chartWidth));
  copy.setAttribute("height", String(chartHeight));
  copy.setAttribute("y", String(header));
  wrapper.append(copy);
  const documentBlob = new Blob([new XMLSerializer().serializeToString(wrapper)], { type: "image/svg+xml;charset=utf-8" });
  if (format === "svg") return download(documentBlob, "echoes-chart.svg");
  const url = URL.createObjectURL(documentBlob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width * 2;
    canvas.height = height * 2;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is unavailable");
    context.scale(2, 2);
    context.drawImage(image, 0, 0);
    const result = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve));
    if (!result) throw new Error("Unable to encode PNG");
    download(result, "echoes-chart.png");
  } finally {
    URL.revokeObjectURL(url);
  }
}
