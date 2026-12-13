import { lineChart } from "./charts";
import { readJournal, saveExperiment, storageAvailable, storeJournal } from "./journal";
import { loadJSON, number, tr } from "./views";
import type { SeriesData } from "./catalog";

type Fold = { event: string; edition: string; origin: number; train: number[];
  actual: number[]; predictions: Record<string, number[]>; scores: Record<string, { mae: number; rmse: number }> };
const valuesLabel = () => tr("Views per day", "Kunjungan per hari");

function dataTable(target: HTMLElement, labels: string[], rows: (number | null)[][]) {
  const table = document.createElement("table");
  const heading = table.createTHead().insertRow();
  labels.forEach(label => {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = label;
    heading.append(cell);
  });
  const body = table.createTBody();
  rows.forEach(row => {
    const line = body.insertRow();
    row.forEach(value => { line.insertCell().textContent = number(value); });
  });
  target.replaceChildren(table);
}

export async function initializeExperiments() {
  const root = document.querySelector<HTMLElement>("[data-experiments]");
  if (!root) return;
  const part = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const set = (selector: string, value: string) => { part(selector).textContent = value; };
  const storage = () => {
    if (!storageAvailable()) set("[data-experiment-storage]", tr("Browser storage is unavailable. Results last for this page.", "Penyimpanan peramban tidak tersedia. Hasil berlaku selama halaman terbuka."));
  };
  const today = () => tr("Day", "Hari");
  const observed = () => tr("Observed", "Teramati");
  const modelNames: Record<string, string> = {
    persistence: tr("Persistence", "Persistensi"), seasonal_naive: tr("Seasonal naive", "Musiman naif"),
    exponential: tr("Exponential", "Eksponensial"), power: tr("Shifted power", "Pangkat bergeser"),
    stretched: tr("Stretched exponential", "Eksponensial teregang"),
  };

  const labModel = part<HTMLSelectElement>("[data-lab-model]");
  const labFields = [...root.querySelectorAll<HTMLInputElement>("[data-lab]")];
  const labPlot = part("[data-lab-plot]");
  let half = 0;
  function renderLab() {
    const [base, amp, scale, shape, end] = labFields.map(field => +field.value);
    const kind = labModel.value;
    labFields.forEach(field => set(`[data-lab-value="${field.dataset.lab}"]`, number(+field.value)));
    labFields[3].disabled = kind === "exponential";
    const excess = (day: number) => kind === "exponential" ? Math.exp(-day / scale)
      : kind === "power" ? (1 + day / scale) ** -shape : Math.exp(-((day / scale) ** shape));
    half = kind === "power" ? scale * (2 ** (1 / shape) - 1)
      : scale * Math.log(2) ** (kind === "exponential" ? 1 : 1 / shape);
    const curve = Array.from({length:end+1}, (_,day) => base + amp * excess(day));
    const simulated = tr("Simulated", "Simulasi");
    lineChart(labPlot, [{label:simulated, values:curve}], {
      start:0, end, title:simulated, unit:valuesLabel(), threshold:base + amp/2,
    });
    set("[data-lab-result]", `${tr("Modeled half-life", "Waktu paruh model")} ${number(half)} ${tr("days", "hari")} · ${tr("Threshold", "Ambang")} ${number(base + amp/2)} ${valuesLabel()}.`);
    dataTable(part("[data-lab-rows]"),[today(),simulated],curve.map((value, day) => [day,value]));
  }
  labFields.forEach(field => { field.oninput = renderLab; });
  labModel.onchange = renderLab;
  part<HTMLButtonElement>("[data-lab-reset]").onclick = () => {
    labFields.forEach(field => { field.value = field.defaultValue; });
    labModel.value = "exponential";
    set("[data-lab-saved]", "");
    renderLab();
  };
  part<HTMLButtonElement>("[data-lab-save]").onclick = () => {
    saveExperiment("laboratory", { value: half, unit: "days" });
    set("[data-lab-saved]", tr("Simulation result recorded.", "Hasil simulasi tercatat."));
    storage();
  };
  new ResizeObserver(renderLab).observe(labPlot);
  renderLab();

  try {
    const [{series}, {forecasts}] = await Promise.all([
      loadJSON<{series: SeriesData[]}>("/data/pilot.json"),
      loadJSON<{forecasts: Fold[]}>("/data/pilot-analysis.json"),
    ]);
    const eclipse = series.find(row => row.event.id === "eclipse" && row.lang === "en")!;
    const duration = eclipse.metric.half_days!;
    const guessButtons = [...root.querySelectorAll<HTMLButtonElement>("[data-guess]")];
    guessButtons.forEach(button => {
      button.setAttribute("aria-pressed","false");
      button.onclick = () => {
        guessButtons.forEach(item => item.setAttribute("aria-pressed",String(item===button)));
        const guess = Number(button.dataset.guess);
        const journal = readJournal();
        journal.guess = guess;
        journal.results.guess = { value: guess, unit: "days" };
        storeJournal(journal);
        const lead = guess === duration ? tr("Correct.", "Tepat.") : tr("Here is the observed result.", "Berikut hasil yang teramati.");
        set("[data-guess-result]", `${lead} ${number(duration)} ${tr("day(s) to the sustained crossing", "hari hingga penurunan terkonfirmasi")} · ${tr("threshold", "ambang")} ${number(eclipse.metric.threshold)} ${valuesLabel()}.`);
        storage();
      };
    });

    const drawPlot = part("[data-draw-plot]");
    const drawing = [...root.querySelectorAll<HTMLInputElement>("[data-draw]")];
    const actual = eclipse.views.slice(90,104);
    const peak = actual[0]!;
    let drawRevealed = false;
    function drawValues() {
      const points = drawing.map(field => [Number(field.dataset.draw), +field.value/100 * peak]);
      const curve = Array.from({ length:14 }, (_,day) => {
        if (day<4) return actual[day];
        const right = points.findIndex(point => point[0] >= day);
        if (right <= 0) return points[0][1];
        const [start,end] = [points[right-1],points[right]];
        return start[1]+(end[1]-start[1])*(day-start[0])/(end[0]-start[0]);
      });
      return curve;
    }
    function renderDraw() {
      const curve = drawValues();
      drawing.forEach(field => set(`[data-draw-value="${field.dataset.draw}"]`, `${field.value}%`));
      const revealed = drawRevealed ? actual : actual.map((value,day) => day < 4 ? value : null);
      lineChart(drawPlot, [{label: observed(),values:revealed}, {label:tr("Your sketch","Sketsa Anda"),values:curve.map((value,day) => day<3 ? null : value)}], {
        start:0,end:13,title:tr("Draw the curve","Gambar kurva"),unit:valuesLabel(),sharedMax:peak,
      });
    }
    function applyPoint(event: PointerEvent) {
      if (drawRevealed || (event.type === "pointermove" && event.buttons === 0)) return;
      const rect = drawPlot.getBoundingClientRect();
      const offset = (event.clientX-rect.left)/rect.width;
      const day = 13 * Math.max(0,Math.min(1,(offset-.14)/.82));
      const closest = drawing.reduce((a,b) => Math.abs(day-Number(a.dataset.draw)) < Math.abs(day-Number(b.dataset.draw)) ? a : b);
      closest.value = String(Math.round(100 * Math.max(0, Math.min(1, (rect.bottom - 29 - event.clientY) / (rect.height-41)))));
      renderDraw();
    }
    drawPlot.addEventListener("pointerdown",applyPoint);
    drawPlot.addEventListener("pointermove",applyPoint);
    drawing.forEach(field => { field.oninput = () => { drawRevealed = false; part("[data-draw-table]").hidden = true; set("[data-draw-result]", ""); renderDraw(); }; });
    part<HTMLButtonElement>("[data-draw-reveal]").onclick = () => {
      const curve = drawValues();
      const errors = actual.flatMap((value,day) => day>=4 && value!==null ? [Math.abs(value-curve[day]!)] : []);
      if (!errors.length) return;
      const mae = errors.reduce((total,error)=>total+error,0)/errors.length;
      drawRevealed = true;
      renderDraw();
      set("[data-draw-result]", `MAE ${number(mae)} ${valuesLabel()} · ${errors.length} ${tr("days scored", "hari dinilai")}.`);
      dataTable(part("[data-draw-rows]"),[today(),tr("Your sketch","Sketsa Anda"),observed()],
        actual.map((value,day) => [day,curve[day],value]).slice(4));
      part("[data-draw-table]").hidden = false;
      saveExperiment("draw", { value: mae, unit: "views" });
      storage();
    };
    part<HTMLButtonElement>("[data-draw-reset]").onclick = () => {
      drawing.forEach(field => { field.value = field.defaultValue; });
      drawRevealed = false;
      set("[data-draw-result]", "");
      part("[data-draw-table]").hidden = true;
      renderDraw();
    };
    new ResizeObserver(renderDraw).observe(drawPlot);
    renderDraw();

    const fold = forecasts.find(row => row.event === "eclipse" && row.edition === "en" && row.origin === 6)!;
    const forecastPlot = part("[data-forecast-plot]");
    const select = part<HTMLSelectElement>("[data-forecast-model]");
    select.replaceChildren(...Object.keys(fold.predictions).map(key => new Option(modelNames[key], key)));
    if ("exponential" in fold.predictions) select.value = "exponential";
    let revealed = false;
    function renderForecast() {
      const name = modelNames[select.value];
      const hide = Array<number | null>(7).fill(null);
      const predict = fold.predictions[select.value];
      const lines = [
        {label: observed(), values: [...fold.train,...(revealed ? fold.actual : hide)]},
        {label: name, values: [...hide,...predict]},
      ];
      if (select.value !== "persistence") lines.push({label:modelNames.persistence,values:[...hide,...fold.predictions.persistence]});
      lineChart(forecastPlot,lines,{start:0,end:13,title:tr("History and forecast","Riwayat dan prediksi"),unit:valuesLabel()});
      part("[data-forecast-key]").replaceChildren(...lines.map(line => {
        const li = document.createElement("li"); li.textContent=line.label; return li;
      }));
    }
    function hideForecast() {
      revealed = false; part("[data-forecast-table]").hidden = true;
      set("[data-forecast-result]", ""); renderForecast();
    }
    select.onchange = hideForecast;
    part<HTMLButtonElement>("[data-forecast-reset]").onclick = () => { hideForecast(); select.focus(); };
    part<HTMLButtonElement>("[data-forecast-reveal]").onclick = () => {
      revealed = true;
      renderForecast();
      const scores=fold.scores[select.value], baseline=fold.scores.persistence;
      const result = scores.mae > baseline.mae ? tr("Persistence had lower error.", "Persistensi memiliki galat lebih rendah.") :
        scores.mae < baseline.mae ? tr("The forecast had lower error.", "Prediksi memiliki galat lebih rendah.") : tr("The errors tied.", "Galatnya sama.");
      set("[data-forecast-result]", `MAE ${number(scores.mae)} · RMSE ${number(scores.rmse)} ${valuesLabel()}. ${modelNames.persistence} MAE ${number(baseline.mae)}. ${result}`);
      dataTable(part("[data-forecast-rows]"), [today(),modelNames[select.value],modelNames.persistence,observed()],
        fold.actual.map((value,index)=>[7+index,fold.predictions[select.value][index],fold.predictions.persistence[index],value]));
      part("[data-forecast-table]").hidden = false;
      saveExperiment("forecast", {value:scores.mae,unit:"views"});
      storage();
    };
    new ResizeObserver(renderForecast).observe(forecastPlot);
    renderForecast();
  } catch {
    set("[data-experiment-storage]",tr("The local eclipse series could not be loaded. The simulation remains available.","Seri gerhana lokal gagal dimuat. Simulasi tetap tersedia."));
  }
}
