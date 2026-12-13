import { events } from "./catalog";
import type { Locale } from "./catalog";

const stories: Record<string, { context: Record<Locale, string>; question: Record<Locale, string> }> = {
  eclipse: { context: { en: "A total solar eclipse crossed North America in April 2024.", id: "Gerhana Matahari total melintasi Amerika Utara pada April 2024." }, question: { en: "How did reading activity change around the eclipse?", id: "Bagaimana aktivitas membaca berubah di sekitar gerhana?" } },
  "m87-image": { context: { en: "In April 2019, the first image of the black hole in M87 was released.", id: "Pada April 2019, citra pertama lubang hitam di M87 dirilis." }, question: { en: "How long did the increase in visits last after the image release?", id: "Berapa lama lonjakan kunjungan bertahan setelah citra dirilis?" } },
  "webb-first-images": { context: { en: "Webb’s first full set of images was released in July 2022.", id: "Set lengkap citra pertama Webb dirilis pada Juli 2022." }, question: { en: "What happened to reading activity after the images were released?", id: "Bagaimana aktivitas membaca berubah setelah citra dirilis?" } },
  "artemis-ii-launch": { context: { en: "Artemis II launched on a crewed journey around the Moon in April 2026.", id: "Artemis II diluncurkan dalam perjalanan berawak mengitari Bulan pada April 2026." }, question: { en: "How did visits change around the launch?", id: "Bagaimana kunjungan berubah di sekitar peluncuran?" } },
  "apollo-50": { context: { en: "July 2019 marked the fiftieth anniversary of the Apollo 11 Moon landing.", id: "Juli 2019 menandai peringatan lima puluh tahun pendaratan Apollo 11 di Bulan." }, question: { en: "How did reading activity change around the anniversary?", id: "Bagaimana aktivitas membaca berubah di sekitar peringatan?" } },
};

for (const event of events) {
  if (!stories[event.id]?.context.en || !stories[event.id]?.context.id || !stories[event.id]?.question.en || !stories[event.id]?.question.id || !event.source) {
    throw new Error(`Missing sourced story content for ${event.id}`);
  }
}

export function story(id: string, locale: Locale) {
  const item = stories[id];
  if (!item) throw new Error(`Missing story: ${id}`);
  return { context: item.context[locale], question: item.question[locale] };
}
