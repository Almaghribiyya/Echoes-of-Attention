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
