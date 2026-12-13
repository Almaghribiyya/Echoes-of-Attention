import { axisBottom, axisLeft, quantileSorted, scaleBand, scaleLinear, select, symbol, symbolCircle, symbolDiamond, symbolSquare, symbolTriangle } from "d3";
import { number, shortLabel, tr } from "./views";
import type { EventInfo } from "./catalog";

type Row = { event: EventInfo; edition: string; category: string; baseline: number | null; duration: number | null; status: string };
type Point = { x: number; y: number; cluster: number };
export function initializeResearch() {
  const root = document.querySelector<HTMLElement>("[data-statistics]");
  if (!root) return;
  const filter = root.querySelector<HTMLSelectElement>("[data-stat-category]")!;
  const all = JSON.parse(root.dataset.rows || "[]") as Row[];
  const clusters = JSON.parse(root.dataset.clusters || "[]") as Point[];
  const scatter = root.querySelector<HTMLElement>("[data-scatter]")!;
  const box = root.querySelector<HTMLElement>("[data-box]")!;
  const tbody = root.querySelector("tbody")!;
  const cluster = root.querySelector<HTMLElement>("[data-clusters-plot]")!;
  function base(target: HTMLElement, title: string, height: number) {
    target.replaceChildren();
    const width = Math.max(target.clientWidth, 230);
    const svg = select(target).append("svg").attr("viewBox", `0 0 ${width} ${height}`).attr("role", "img").attr("aria-label", title);
    return { width, svg };
  }
  function redraw() {
    const records = all.filter(row => !filter.value || row.category === filter.value);
    const observed = records.filter(row => row.duration != null && row.baseline != null);
    const { width, svg } = base(scatter, tr("Baseline versus measured half-life", "Baseline terhadap waktu paruh terukur"), 255);
    const hx = scaleLinear().range([46, width - 16]).domain([0, Math.max(1, ...observed.map(row => Math.log10(1 + row.baseline!)))]).nice();
    const hy = scaleLinear().range([221, 14]).domain([0, Math.max(1, ...observed.map(row => row.duration!))]).nice();
    svg.append("g").attr("transform", "translate(0,221)").call(axisBottom(hx).ticks(5));
    svg.append("g").attr("transform", "translate(46,0)").call(axisLeft(hy).ticks(5));
    svg.selectAll("circle").data(observed).join("circle")
      .attr("cx", row => hx(Math.log10(1 + row.baseline!))).attr("cy", row => hy(row.duration!))
      .attr("r", 4.3).attr("fill", "var(--green)").attr("opacity", .75)
      .append("title").text(row => `${shortLabel(row.event)} ${row.edition.toUpperCase()} · ${number(row.baseline)} · ${number(row.duration)}`);

    const groups = [...new Set(records.map(row => row.category))].map(category => {
      const group = records.filter(row => row.category === category);
      const label = [...filter.options].find(option => option.value === category)!.textContent ?? category;
      const durations = group.flatMap(row => row.duration === null ? [] : [row.duration]).sort((a,b) => a-b);
      return { category, label, durations, n: durations.length, censored: group.filter(row => row.status === "right_censored").length, total: group.length,
        q1: quantileSorted(durations,.25), median: quantileSorted(durations,.5), q3: quantileSorted(durations,.75) };
    });
    const height = 35 * groups.length + 38;
    const { width: boxWidth, svg: shape } = base(box, tr("Box plots of measured durations", "Box plot durasi terukur"), height);
    const bx = scaleLinear().domain(hy.domain()).range([34, boxWidth - 14]);
    const by = scaleBand().domain(groups.map(group => group.category)).range([9,height-31]).padding(.24);
    shape.append("g").attr("transform", `translate(0,${height-27})`).call(axisBottom(bx).ticks(5));
    tbody.replaceChildren();
    groups.forEach((group, index) => {
      const y = by(group.category)! + by.bandwidth() / 2;
      shape.append("text").attr("x", 6).attr("y", y + 4).attr("fill","currentColor").text(String(index+1));
      if (group.q1 !== undefined && group.q3 !== undefined && group.median !== undefined) {
        shape.append("line").attr("x1",bx(group.durations[0])).attr("x2",bx(group.durations.at(-1)!))
          .attr("y1",y).attr("y2",y).attr("stroke","var(--green)");
        shape.append("rect").attr("x",bx(group.q1)).attr("y",y-8)
          .attr("width",Math.max(1,bx(group.q3)-bx(group.q1))).attr("height",16)
          .attr("fill","var(--card)").attr("stroke","var(--green)");
        shape.append("line").attr("x1",bx(group.median)).attr("x2",bx(group.median))
          .attr("y1",y-8).attr("y2",y+8).attr("stroke","var(--accent)").attr("stroke-width",2);
      }
      const tableRow = document.createElement("tr");
      [`${index+1}. ${group.label}`,number(group.n),number(group.censored),
        number(group.total-group.n-group.censored),number(group.q1),number(group.median),number(group.q3)]
        .forEach((value,i) => {
          const cell = document.createElement(i === 0 ? "th" : "td");
          if (i === 0) cell.setAttribute("scope","row");
          cell.textContent = value;
          tableRow.append(cell);
        });
      tbody.append(tableRow);
    });
    if (clusters.length) {
      const { width: cw, svg: points } = base(cluster, tr("Cluster projection along the first two principal components", "Proyeksi klaster pada dua komponen utama"), 270);
      const cx = scaleLinear().domain([Math.min(...clusters.map(point => point.x)), Math.max(...clusters.map(point => point.x))]).nice().range([40,cw-12]);
      const cy = scaleLinear().domain([Math.min(...clusters.map(point => point.y)), Math.max(...clusters.map(point => point.y))]).nice().range([229,14]);
      points.append("g").attr("transform","translate(0,229)").call(axisBottom(cx).ticks(5));
      points.append("g").attr("transform","translate(40,0)").call(axisLeft(cy).ticks(5));
      const shapes = [symbolCircle,symbolDiamond,symbolSquare,symbolTriangle];
      points.selectAll("path.point").data(clusters).join("path").attr("class","point")
        .attr("d",point=>symbol(shapes[point.cluster % shapes.length],55)())
        .attr("transform",point=>`translate(${cx(point.x)},${cy(point.y)})`).attr("fill","var(--green)");
    }
  }
  new ResizeObserver(redraw).observe(scatter);
  filter.onchange = redraw;
  redraw();
}
