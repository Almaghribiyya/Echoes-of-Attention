import astronomy from "../public/data/astronomy-v1/index.json";

export type Locale = "en" | "id";
export type Edition = Locale;
export type Category = "sky-events" | "observations" | "cosmology" | "missions";

export interface EventInfo {
  id: string;
  date: string;
  category: string;
  scope: string;
  qid: string;
  en: string;
  id_label: string;
  source: string;
  link_type?: string;
  anchor_kind?: string;
}

export interface Metric {
  baseline: number | null;
  peak_day: number | null;
  peak: number | null;
  threshold: number | null;
  half_days: number | null;
  last_evaluable: number | null;
  echo_day: number | null;
  status: string;
}

export interface SeriesInfo {
  event: EventInfo;
  lang: string;
  title: string | null;
  api: string | null;
  status: string;
  metric: Metric;
  n: number;
  version: string;
  cutoff: string;
  path: string;
}

export interface SeriesData extends SeriesInfo {
  views: (number | null)[];
}

export const seriesIndex: SeriesInfo[] = astronomy.series.map(row => ({
  ...row, version: astronomy.version, cutoff: row.source_cutoff,
  path: '/data/astronomy-v1/' + row.series_path,
}));
export const events = [...new Map(seriesIndex.map(row => [row.event.id, row.event])).values()];
export const availableSeries = seriesIndex.filter(row => row.n > 0);
export const categories: Record<Category, [string, string]> = {
  "sky-events": ["Sky events", "Fenomena langit"],
  observations: ["Objects and observations", "Benda langit dan observasi"],
  cosmology: ["Cosmology", "Kosmologi"],
  missions: ["Science missions and exploration", "Misi ilmiah dan eksplorasi"],
};

export const text = (locale: Locale, en: string, id: string) => locale === "id" ? id : en;
export const eventName = (event: EventInfo, locale: Locale) => text(locale, event.en, event.id_label);
export const route = (locale: Locale, page = "") => `${locale === "id" ? "/id/" : "/"}${page ? page + "/" : ""}`;
export const seriesKey = (row: SeriesInfo) => row.event.id + "/" + row.lang;
export const categoryName = (category: string, locale: Locale) => text(locale, ...categories[category as Category]);
