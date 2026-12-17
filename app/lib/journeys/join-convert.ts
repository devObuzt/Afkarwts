import { findMemberByPhone, normalizeImportPhone, type Member } from "../db";
import { hebrewNameFor } from "../forms/hebrew-name";
import { convertToMember, type ConvertResult } from "../members/convert";
import { paymentCandidates, type PaymentCandidate } from "../members/payment-match";
import { productsForClient, type Product } from "../members/products";

/**
 * الضمّ لمسار **والتحويل لمنتسب** بطلب واحد.
 *
 * 🔑 طلب وسام (17.12): «لما بدي أضيف منتسب، كل القواعد الموجودة حالياً،
 * بالإضافة للموجود بتحويل المنتسب من الواتساب». يعني نفس شاشتَي الدفع
 * والمنتَج — فما بيضل الواحد يضيف من المسار وبعدين يروح يدوّر على
 * محادثته باللوحة ليحوّله.
 *
 * ⚠️ **للواحد وبس.** الدفع والمنتَج قرار عن إنسان — تطبيق نفس الجواب
 * على أربعين سطر بيكتب أربعين سطر غلط بالدفتر.
 */

export type SingleContext = {
  /** موجود عنا خلص؟ معرّفه. جديد = `null`. */
  memberId: number | null;
  hebrewName: string;
  products: Array<Omit<Product, "marks"> & { marks: string[] }>;
  maySeeIncome: boolean;
  payments: PaymentCandidate[];
};

/**
 * اللي بتلزمه شاشتَي الدفع والمنتَج — **قبل** ما يكون للمنتسب صف.
 *
 * 🔑 **المطابقة بتشتغل على رقم واسم، مش على معرّف.** لهيك المنتسب
 * الجديد بينبعت كلقطة معرّفها `0`: `paymentCandidates` بتقرا `phone`
 * و`name` وبس، و`takenBy` بتضل صحيحة لأن ولا دفعة مربوطة بالصفر.
 */
export function singleContext(row: { name: string; phone: string }, maySeeIncome: boolean): SingleContext {
  const phone = normalizeImportPhone(row.phone);
  const existing = phone ? findMemberByPhone(phone) : null;
  const member =
    existing ?? ({ id: 0, name: row.name, phone: phone || row.phone, hebrewName: "" } as unknown as Member);

  return {
    memberId: existing?.id ?? null,
    // المحفوظ بيغلب الاقتراح — الأدمن صحّحه مرة، ما منرجع نخمّن فوقه.
    hebrewName: existing?.hebrewName || hebrewNameFor(row.name || existing?.name || ""),
    products: productsForClient(),
    maySeeIncome,
    // 🔒 الدفعات دخل أفكار — نفس قاعدة `/api/members/convert`.
    payments: maySeeIncome ? paymentCandidates(member) : []
  };
}

export type JoinConvert = {
  paid?: boolean;
  method?: number | null;
  paymentId?: number | null;
  products?: string[];
  hebrewName?: string;
};

/**
 * بتحوّل اللي انضمّ لتوّه.
 *
 * بترجّع `null` لما ما يكون في شي تعمله (بلا منتَج = بلا تحويل)، عشان
 * المسار السريع «ضمّه وبس» يضل يشتغل زي ما كان.
 */
export function convertJoined(
  input: {
    phone: string;
    convert: JoinConvert | undefined;
    mayLinkPayment: boolean;
    /** مجموعة المسار — استمارتها هي اللي بتتعلّم أعمدة المنتَج. */
    groupId: number;
  },
  byUserId: number
): ConvertResult | null {
  if (!input.convert?.products?.length) {
    return null;
  }

  const member = findMemberByPhone(normalizeImportPhone(input.phone));
  if (!member) {
    return { ok: false, error: "ما لقينا المنتسب بعد الضمّ." };
  }

  /*
   * 🔑 **الاسم بيجي من القاعدة مش من الطلب.** الضمّ خلص قرّر شو بيصير
   * بالاسم (خلّي القديم / الجديد محلّه / الاتنين) — ولو بعتنا الاسم
   * المكتوب بالشاشة هون، كان التحويل بيكتب فوق قرار «خلّي القديم»
   * بصمت.
   */
  return convertToMember(
    {
      memberId: member.id,
      name: member.name,
      hebrewName: (input.convert.hebrewName ?? "").trim() || member.hebrewName || hebrewNameFor(member.name),
      paid: Boolean(input.convert.paid),
      method: input.convert.method ?? null,
      paymentId: input.convert.paymentId ?? null,
      products: input.convert.products,
      // الدفعة هي هالمسار نفسه — المنتسب انضمّ لمجموعته بالضمّ.
      cleanGroupId: null,
      // ...فاستمارة هالمجموعة هي اللي بتتعلّم، بلا ضمّ تاني.
      formGroupId: input.groupId,
      mayLinkPayment: input.mayLinkPayment
    },
    byUserId
  );
}
