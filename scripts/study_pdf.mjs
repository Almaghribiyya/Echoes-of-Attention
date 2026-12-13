import fs from "node:fs/promises";
import { chromium } from "playwright";

const [source, output] = process.argv.slice(2);
const markup = await fs.readFile(source, "utf8");
const analysis = JSON.parse(await fs.readFile(new URL("../research/artifacts/extension-analysis.json", import.meta.url), "utf8"));
const statuses = [["observed","Measured"],["weak_signal","Weak"],["insufficient","Incomplete"]];
const bars = statuses.map(([key,label]) => {
  const count = analysis.summary.status[key] ?? 0;
  return `<li><span>${label}</span><i style="width:${100*count/analysis.series}%"></i><strong>${count}</strong></li>`;
}).join("");
const graphic = `<figure aria-label="Empirical status counts"><figcaption>Empirical status counts (${analysis.series} edition records)</figcaption><ul>${bars}</ul></figure>`;
const content = markup
  .replace("<h3>Retrospective curves</h3>", graphic + "<h3>Retrospective curves</h3>")
  .replace('<a href="STUDY.ipynb">notebook</a>', "<code>STUDY.ipynb</code>")
  .replace('<a href="STUDY-PROTOCOL.md">frozen protocol</a>', "<code>STUDY-PROTOCOL.md</code>");
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <title>Echoes of Attention · Research report</title><style>
    @page { size: A4; margin: 17mm; }
    body { color: #252820; font: 10.5pt/1.36 Georgia, serif; }
    h1, h2, h3 { color: #304f43; line-height: 1.08; break-after: avoid; }
    h1 { font-size: 37pt; margin: 0; letter-spacing: -1pt; }
    h2 { font-size: 17pt; margin-top: 5pt; }
    h3 { font-size: 13pt; margin-bottom: 5pt; }
    p { orphans: 3; widows: 3; }
    table { border-collapse: collapse; width: 100%; break-inside: avoid; font: 9pt/1.32 sans-serif; }
    th, td { border-bottom: 1px solid #c5bcaa; padding: 4pt 5pt; text-align: left; }
    thead { background: #f5f1e8; }
    a { color: #304f43; }
    code { font-size: 8pt; overflow-wrap: anywhere; }
    figure { margin: 10pt 0; break-inside: avoid; }
    figcaption { color: #304f43; font-weight: bold; }
    figure ul { padding: 0; list-style: none; }
    figure li { display: grid; grid-template-columns: 72pt 1fr 28pt; gap: 5pt; align-items: center; }
    figure li i { background: #304f43; height: 7pt; }
    </style></head><body>${content}</body></html>`);
  await page.pdf({ path: output, preferCSSPageSize: true, printBackground: true, tagged: true });
} finally {
  await browser.close();
}
