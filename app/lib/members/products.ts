/**
 * منتجات وخدمات أفكار.
 *
 * من شرح وسام 01.11. **مسار** = مرافقة بقواعدها · **إضافة** = منتَج
 * بينضاف. المنتسب بيقدر يحمل أكثر من واحد.
 *
 * ✅ ولما يختار خدمة فيها أسبوع كلين، بتنعرض دفعات كلين المفتوحة
 * ليختار منهن (`includesClean`) — والمنتسبة بتنضاف لمجموعة الدفعة،
 * فبتاخد استمارتها ورسائل أسبوعها لحالهن.
 */
import { NOTE_COLUMNS, type NoteKey } from "../forms/note-columns";

export type Product = {
  key: string;
  label: string;
  detail: string;
  kind: "path" | "addon";
  /**
   * الخدمة فيها أسبوع كلين، فبتنعرض دفعاتها المفتوحة.
   *
   * 🔑 **الملصق مش هو الدفعة.** «إكسترا» فيه أسبوع كلين **خلال** تلات
   * شهور — فساعة التحويل ممكن تكون الدفعة لسّه ما انفتحت. لهيك
   * الاختيار اختياري دايماً: «بلا دفعة الآن» قرار صالح، والإضافة
   * بتصير بعدين من شاشة الدفعة.
   */
  includesClean?: boolean;
  /**
   * أعمدة تقرير الاستمارات اللي بتتعلّم **«نعم»** لحالها ساعة الاختيار
   * (طلب وسام 17.12).
   *
   * 🔑 **هون المعرفة، مش بالكود اللي بيكتب.** «أوشن كلين» فيها شيبر
   * بتعريفها (شوف `detail` فوقها)، و«إكسترا» كمان — فاللي بيعلّم
   * بيقرا من هون وما بيعرف أسماء المنتجات أصلاً. تصليح أي غلط بفهم
   * المنتَج سطر واحد بهالملف.
   */
  marks?: NoteKey[];
};

export const PRODUCTS: Product[] = [
  { key: "clean", label: "أسبوع كلين", detail: "الأكثر طلباً — الدفعة باسمها وتاريخها", kind: "path", includesClean: true },
  { key: "ocean-clean", label: "أوشن كلين", detail: "كلين + شيبر", kind: "path", includesClean: true, marks: ["ocean", "shaper"] },
  { key: "step", label: "مسار ستيب", detail: "مرافقة 3 أشهر مع أفكار", kind: "path" },
  { key: "extra", label: "مسار إكسترا", detail: "ستيب + أسبوع كلين خلال الـ3 أشهر + شيبر", kind: "path", includesClean: true, marks: ["shaper"] },
  { key: "shaper", label: "شيبر", detail: "المكمّل الغذائي — بينشرى لحاله كمان", kind: "addon", marks: ["shaper"] }
];

/**
 * المنتجات بالشكل اللي بتروح فيه للشاشة.
 *
 * 🔑 **المفتاح بينقلب لعنوان العمود.** الشاشة بتكتب «بيعلّم … بتقرير
 * الاستمارات»، والمستخدم بيدوّر على هالعمود برأس الجدول — فلازم يشوف
 * `SHAPER` زي ما هو مكتوب هناك، مش `shaper`.
 */
export function productsForClient() {
  return PRODUCTS.map((product) => ({
    ...product,
    marks: (product.marks ?? []).map(
      (key) => NOTE_COLUMNS.find((column) => column.key === key)?.label ?? key
    )
  }));
}
