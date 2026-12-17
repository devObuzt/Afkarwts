/*
 * بيانات بحتة بلا قاعدة — عشان تنقرا من لائحة المنتجات ومن الشاشة كمان.
 * كانت جوّا `notes.ts`، واللي بيستورد من هناك بيجرّ معه `getDb`.
 */
/**
 * The columns Afkar fill in themselves, in the order they appear after the
 * phone. They are not answers: nobody who registered wrote them, so they
 * live in their own table and never travel with her answers.
 *
 * Deliberately dumb for now — five free-text columns, by Wisam's own
 * instruction: «مش بدي تفهمهن، رح نفهمهن لقدام». Giving one of them a
 * meaning later is a change here and nowhere else.
 */
export const NOTE_COLUMNS = [
  { key: "medical", label: "ملاحظات طبية" },
  { key: "ocean", label: "OCEAN" },
  { key: "sending", label: "ملاحظات للإرسال" },
  // المفتاح «mashbaha» بيضل زي ما هو: القيم المكتوبة محفوظة عليه،
  // وتغييره بيتّم القيم اللي جوّا. العنوان بس هو اللي انعدّل — كان
  // نقحرة لـ«משפחה» وما بتعني إشي بالعربي.
  { key: "mashbaha", label: "العائلة" },
  { key: "shaper", label: "SHAPER" }
] as const;

export type NoteKey = (typeof NOTE_COLUMNS)[number]["key"];

export function isNoteKey(value: string): value is NoteKey {
  return NOTE_COLUMNS.some((column) => column.key === value);
}

