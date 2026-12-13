import pilot from "../public/data/pilot.json";
import extension from "../public/data/extension-v1/index.json";

export type Locale = "en" | "id";
export type Edition = Locale;
export type Category = "technology" | "science" | "history" | "internet" | "politics" | "gaming";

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

const pilotIndex: SeriesInfo[] = pilot.series.map(({ views: _views, ...row }) => ({
  ...row, version: pilot.version, cutoff: pilot.cutoff, path: "/data/pilot.json",
}));
const extensionIndex: SeriesInfo[] = extension.series.map(row => ({
  ...row, version: extension.version, cutoff: extension.cutoff,
  path: `/data/extension-v1/${row.series_path}`,
}));

export const seriesIndex = [...pilotIndex, ...extensionIndex];
export const events = [...new Map(seriesIndex.map(row => [row.event.id, row.event])).values()];
export const availableSeries = seriesIndex.filter(row => row.n > 0);
export const categories: Record<Category, [string, string]> = {
  technology: ["Technology", "Teknologi"], science: ["Science", "Sains"],
  history: ["Historical events", "Peristiwa sejarah"], internet: ["Internet culture", "Budaya internet"],
  politics: ["Politics", "Politik"], gaming: ["Gaming and esports", "Gim dan esports"],
};

export const text = (locale: Locale, en: string, id: string) => locale === "id" ? id : en;
export const eventName = (event: EventInfo, locale: Locale) => text(locale, event.en, event.id_label);
export const route = (locale: Locale, page = "") => `${locale === "id" ? "/id/" : "/"}${page ? page + "/" : ""}`;
export const seriesKey = (row: SeriesInfo) => row.event.id + "/" + row.lang;
export const astronomyIds = new Set(["eclipse", "m87-image", "webb-first-images", "artemis-ii-launch"]);
export const categoryName = (category: string, locale: Locale) => category === "astronomy" ? text(locale, "Astronomy", "Astronomi") : text(locale, ...categories[category as Category]);
