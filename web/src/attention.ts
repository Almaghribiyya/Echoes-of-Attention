import { text } from "./catalog";
import type { Locale, SeriesInfo } from "./catalog";

export function describeAttention(row: SeriesInfo | undefined, locale: Locale): string {
  const t = (en: string, id: string) => text(locale, en, id);
  if (!row?.n) return t("Data for this edition is unavailable.", "Data untuk edisi ini belum tersedia.");
  const { status, half_days: days } = row.metric;
  if (status === "observed" && days !== null && Number.isInteger(days) && days > 0) {
    return t(`The spike in views halved ${days} ${days === 1 ? "day" : "days"} after its peak.`, `Lonjakan kunjungan turun separuh dalam ${days} hari setelah puncak.`);
  }
  switch (status) {
    case "weak_signal": return t("The views do not show a clear enough spike to estimate its duration.", "Data kunjungan tidak menunjukkan lonjakan yang cukup jelas untuk dihitung durasinya.");
    case "gap": return t("Missing days prevent a reliable estimate.", "Ada hari tanpa data sehingga durasinya belum dapat dipastikan.");
    case "right_censored": return t("The observation ended before a drop by half could be confirmed.", "Saat pengamatan berakhir, penurunan separuh belum terkonfirmasi.");
    default: return t("There is too little data to estimate a duration.", "Data belum cukup untuk menghitung durasi.");
  }
}

export function attentionMilestones(row: SeriesInfo | undefined, locale: Locale) {
  if (!row) return [];
  const t = (en: string, id: string) => text(locale, en, id);
  const offset = (day: number) => new Date(Date.parse(row.event.date) + day * 86400000).toISOString().slice(0, 10);
  const items = [{ label: t("Event", "Peristiwa"), value: row.event.date }];
  const peak = row.metric.peak_day;
  if (!row.n || peak === null || !Number.isInteger(peak)) return items;
  items.push({ label: t("Peak in views", "Puncak kunjungan"), value: offset(peak) });
  const half = row.metric.half_days;
  if (row.metric.status === "observed" && half !== null && Number.isInteger(half) && half > 0 && offset(peak + half + 2) <= row.cutoff) {
    items.push({ label: t("Half-drop confirmed", "Penurunan separuh terkonfirmasi"), value: offset(peak + half) });
  } else if (row.metric.status === "right_censored") {
    items.push({ label: t("Half-drop", "Penurunan separuh"), value: t(`Not confirmed through ${row.cutoff}`, `Belum terkonfirmasi sampai ${row.cutoff}`) });
  }
  return items;
}

export function hasValidConfirmation(row: SeriesInfo, views: (number | null)[]): boolean {
  const { peak_day: peak, half_days: half, threshold } = row.metric;
  if (row.metric.status !== "observed") return true;
  if (peak === null || half === null || threshold === null || !Number.isInteger(peak) || !Number.isInteger(half) || half <= 0) return false;
  return [0, 1, 2].every(offset => {
    const value = views[90 + peak + half + offset];
    return value !== null && value !== undefined && value <= threshold;
  });
}
