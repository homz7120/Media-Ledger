// Reader links are separate from the metadata APIs: no reader credentials or
// undocumented API access is required to discover and track a title.
export const READING_SOURCES = [
  { name: "MangaDex", url: "https://mangadex.org/", language: "AR / EN", kind: "catalog", types: ["manga"] },
  { name: "Weeb Central", url: "https://weebcentral.com/", language: "EN", kind: "reader", types: ["manga"] },
  { name: "Comix — domain updates", url: "https://comix.to/user/domain-move", language: "EN", kind: "reader", types: ["comic"] },
  { name: "عاشق / 3asq", url: "https://3asq.online/", language: "AR", kind: "reader", types: ["manga"] },
  { name: "Batcave", url: "https://batcave.biz/", language: "EN", kind: "reader", types: ["comic"] },
  { name: "MANGA Plus by SHUEISHA", url: "https://mangaplus.shueisha.co.jp/", language: "EN +", kind: "publisher", types: ["manga"] },
  { name: "WEBTOON", url: "https://www.webtoons.com/en/", language: "EN +", kind: "publisher", types: ["manga","comic"] }
];
export const PUBLICATION_LABELS = {
  ongoing: ["مستمر", "Ongoing"], finished: ["مكتمل", "Finished"], hiatus: ["متوقف مؤقتًا", "On hiatus"], cancelled: ["ملغى", "Cancelled"], unknown: ["الحالة غير معروفة", "Status unknown"]
};
export function publicationLabel(status, lang) { const labels = PUBLICATION_LABELS[status] || PUBLICATION_LABELS.unknown; return labels[lang === "ar" ? 0 : 1]; }
