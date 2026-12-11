import { placeOf, REGION_LABEL, type Region } from "@/app/lib/forms/regions";
import { submissionGrid, type SubmissionGrid } from "@/app/lib/forms/report";
import { type CarrierKey } from "./carriers";
import { carrierOfTown, carrierOverrides } from "./town-carrier";

/**
 * الدفعة محوّلة لطلبيات توصيل.
 *
 * هون منفس المكان اللي ملف الوورد بينبنى منه — نفس الصفوف ونفس البلاد
 * ونفس الترتيب — بس بدل ما تنطبع، بتتحوّل لحمولة API.
 */

export type Parcel = {
  submissionId: number;
  /** معرّف ثابت للطلبية: نفس المنتسبة على نفس الاستمارة بتعطي نفس المعرّف دايماً. */
  orderId: string;
  name: string;
  phone: string;
  /**
   * البلد زي ما بتنعرض وبتنطبع — **عبري إذا انتثبّت**، لأن السائق
   * بيقرا عبري.
   */
  town: string;
  /**
   * نفس البلد بالعربي.
   *
   * 🔴 **مش ترف — رود فينيتي بتطابق بالعربي.** جدول مناطقهم عربي
   * (`ArabicCityName` و`AreaName`)، فالمطابقة على `town` العبري
   * بترجّع «ما إلها منطقة» على **كل** شحنة مركز وجنوب وقدس وضفة،
   * والدفعة كلها بتنوقف. انكشف بفحص الحلقة الكاملة: الإرسال
   * التجريبي 09.12 بنى الطلبيات بالإيد بأسماء عربية فمرق، والشاشة
   * بتبني من `planParcels` اللي بيفضّل العبري.
   */
  townArabic: string;
  /** العنوان كامل وبسطر واحد، والبلد جوّاه. */
  address: string;
  notes: string;
  region: Region | null;
  carrier: CarrierKey | null;
  /** شو ناقص أو غلط فيها — لما تكون مليانة، الطلبية ما بتنبعت. */
  problems: string[];
};

/** الأرقام العربية-الهندية بترجع لاتينية: «بيت ٣أ» ← «بيت 3أ». */
export function latinDigits(value: string) {
  return (value ?? "").replace(/[٠-٩۰-۹]/g, (digit) => {
    const code = digit.charCodeAt(0);
    const base = code >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(code - base);
  });
}

/**
 * التلفون بالشكل اللي الشركتين بتقبلوه: `05XXXXXXXX` للمحلي و`+9705…`
 * للضفة.
 *
 * 🔑 الرقم بيوصل بعشر صيغ — `+972-54-584-9940` و`0545849940` و
 * `972545849940` — والشركتين بترفضوا اللي مش على شكلهن. والأرقام
 * العربية-الهندية بتخرب المقارنة قبل ما تبلّش، فبتنسوّى أول إشي.
 */
export function carrierPhone(value: string) {
  const digits = latinDigits(value ?? "").replace(/\D/g, "");
  if (!digits) {
    return "";
  }
  // الضفة بتضل بمفتاح دولتها: سائق إسرائيلي ما بيوصلها أصلاً، والرقم
  // بلا مفتاح بينقرا كرقم محلي غلط.
  if (digits.startsWith("970")) {
    return `+${digits}`;
  }
  if (digits.startsWith("972")) {
    return `0${digits.slice(3).replace(/^0/, "")}`;
  }
  if (digits.startsWith("0")) {
    return digits;
  }
  return `0${digits}`;
}

const PHONE_OK = /^(05\d{8}|\+9705\d{8})$/;

/**
 * العنوان اللي بينبعت للشركة.
 *
 * 🔴 **البلد لازمة تكون جوّا نص العنوان.** شدوان ما إلها حقل بلد أبداً
 * — عندها `address` وبس — وثلث النساء بتكتب العنوان بلا بلد («الظهر،
 * شارع الطيب صالح، بيت ٣أ»). فسائق بياخد هالسطر لحاله ما بيعرف وين
 * يروح. لهيك البلد بتنحطّ بالأول دايماً، وإذا هي أصلاً مكتوبة
 * بالتفصيل ما بتنكرّر.
 *
 * والسطور الجديدة بتنلمّ لسطر واحد: الحقل عند الشركتين سطر، ونزول
 * السطر بينقطع العنوان بنصّه.
 */
export function carrierAddress(town: string, detail: string) {
  const flat = latinDigits(detail ?? "")
    .replace(/\s*\n+\s*/g, " - ")
    .replace(/\s+/g, " ")
    .trim();
  const place = latinDigits(town ?? "").trim();

  if (!place) {
    return flat.slice(0, 300);
  }
  if (!flat) {
    return place.slice(0, 300);
  }
  // البلد مذكورة بالتفصيل أصلاً؟ ما بتنكرّر.
  const already = flat.slice(0, place.length + 4).includes(place);
  return (already ? flat : `${place} - ${flat}`).slice(0, 300);
}

/** العنوان اللي طوله ملفت = غالباً رسالة للمكتب مش عنوان. */
const CHATTY = 90;

function problemsOf(parcel: Omit<Parcel, "problems">, detail: string) {
  const problems: string[] = [];

  if (!parcel.name.trim()) {
    problems.push("بلا اسم");
  }
  if (!PHONE_OK.test(parcel.phone)) {
    problems.push(parcel.phone ? `تلفون شكله غلط: ${parcel.phone}` : "بلا تلفون");
  }
  if (!detail.trim()) {
    problems.push("بلا عنوان بالتفصيل");
  }
  if (parcel.address.length < 3) {
    problems.push("العنوان أقصر من 3 حروف");
  }
  // 🔑 **الوقفة على الشركة مش على المنطقة.** البلد اللي وسام حدّد
  // شركتها بإيده إلها سائق حتى لو مش بجدول المناطق — فوقفها كان
  // بيرفض قرار مأخوذ. والنص بيقول وين ينتحلّ: العمود بتقرير
  // الاستمارات، مش ملف كود.
  if (parcel.carrier === null) {
    problems.push(`ما حدّدنا شركة التوصيل لـ«${parcel.town || "بلا بلد"}» — حدّدها بعمود «شركة التوصيل» بالتقرير`);
  }
  return problems;
}

/** تحذيرات بتنعرض بلا ما توقف الإرسال — وسام بيقرّر. */
function warningsOf(detail: string) {
  const warnings: string[] = [];
  const flat = detail.replace(/\s+/g, " ").trim();
  if (flat.length > CHATTY) {
    warnings.push("العنوان طويل — اقرأه، غالباً رسالة مش عنوان");
  }
  return warnings;
}

export type ParcelPlan = {
  formId: number;
  formName: string;
  groupName: string;
  parcels: Parcel[];
  warnings: Map<number, string[]>;
};

/**
 * الدفعة كلها كطلبيات.
 *
 * بتاخد المقبولين وبس (`state = 'added'`): تسجيل لسّه ما انراجع أو
 * انرفض ما بيستاهل صندوق.
 */
export function planParcels(formId: number): ParcelPlan | null {
  const grid = submissionGrid(formId, { state: "added" });
  if (!grid) {
    return null;
  }

  const addressColumn = findAddressColumn(grid);
  // قراءة وحدة للدفعة كلها بدل استعلام لكل صفّ.
  const overrides = carrierOverrides();
  const parcels: Parcel[] = [];
  const warnings = new Map<number, string[]>();

  for (const row of grid.rows) {
    const arabicTown = grid.cityColumn === null ? "" : (row.cells[grid.cityColumn] ?? "");
    // الاسم اللي بيوصل السائق عبري، زي ملفات الوورد. وإذا ما انتثبّت
    // بعد، العربي أحسن من فراغ.
    const name = (row.hebrew.name || (grid.nameColumn === null ? "" : row.cells[grid.nameColumn]) || "").trim();
    const town = (row.hebrew.city || arabicTown || "").trim();
    const detail = addressColumn === null ? "" : (row.cells[addressColumn] ?? "");
    const place = placeOf(arabicTown, row.hebrew.city);

    const base = {
      submissionId: row.submissionId,
      orderId: `afkar-${formId}-${row.submissionId}`,
      name,
      phone: carrierPhone(row.phone),
      town,
      townArabic: arabicTown,
      address: carrierAddress(town, detail),
      notes: (row.notes.sending ?? "").trim(),
      region: place?.region ?? null,
      carrier: carrierOfTown([arabicTown, row.hebrew.city], overrides)
    };

    parcels.push({ ...base, problems: problemsOf(base, detail) });

    const rowWarnings = warningsOf(detail);
    if (rowWarnings.length > 0) {
      warnings.set(row.submissionId, rowWarnings);
    }
  }

  return { formId, formName: grid.formName, groupName: grid.groupName, parcels, warnings };
}

/**
 * عمود «العنوان بالتفصيل».
 *
 * بينلاقى بنص العنوان مش بمحلّه: الاستمارة بتنعدّل لكل دفعة، فرقم
 * العمود بيزحل. وإذا ما انلاقى، كل الطلبيات بتطلع «بلا عنوان» —
 * وهاد بيبيّن بالمعاينة قبل أي إرسال.
 */
function findAddressColumn(grid: SubmissionGrid) {
  const at = grid.columns.findIndex((label) => label.includes("العنوان"));
  return at === -1 ? null : at;
}

/** الطلبيات مرتّبة على الشركات، وبوسطها اللي موقوف. */
export function groupByCarrier(plan: ParcelPlan) {
  const ready = new Map<CarrierKey, Parcel[]>();
  const blocked: Parcel[] = [];

  for (const parcel of plan.parcels) {
    if (parcel.problems.length > 0 || parcel.carrier === null) {
      blocked.push(parcel);
      continue;
    }
    const list = ready.get(parcel.carrier) ?? [];
    list.push(parcel);
    ready.set(parcel.carrier, list);
  }

  return { ready, blocked };
}

/**
 * شغل شركة وحدة مفصول على المناطق — `[{ label: "الشمال", n: 22 }, …]`.
 *
 * بترجّع قايمة مش سطر مركون: الشاشة بتعرضهن شرايح، والركن
 * بـ`·` كان بيجبرنا نفكّ النص من جديد عند العرض.
 */
export function regionTally(parcels: Parcel[]) {
  const tally = new Map<Region, number>();
  for (const parcel of parcels) {
    if (parcel.region) {
      tally.set(parcel.region, (tally.get(parcel.region) ?? 0) + 1);
    }
  }
  return [...tally].map(([region, n]) => ({ label: REGION_LABEL[region], n }));
}
