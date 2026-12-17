import { getDb, getMember, type Member } from "../db";
import { hebrewNameFor } from "../forms/hebrew-name";
import { ensureManagedLabel, addLabel } from "../labels/store";
import { ensureSubmissionForMember } from "../forms/enroll-row";
import { markNotesForMember, type NoteKey } from "../forms/notes";
import { isCandidateFor, linkPayment } from "./payment-match";
import { PRODUCTS } from "./products";

/**
 * تحويل عضو نادي إلى **منتسب**.
 *
 * 🔑 المرحلة على نفس الصف مش جدول تاني (قرار وسام 01.11) — نفس الإنسان
 * ونفس المحادثة ونفس التاريخ. التحويل بيغيّر `stage` وبيعلّق المنتجات
 * كملصقات، وبيربط الدفعة اللي وثّقها الأدمن.
 *
 * كل شي بترانزكشن وحدة: منتسب نصّه متحوّل — مرحلته تغيّرت وملصقاته لأ —
 * بيصير صفّ بيرد على بعض الاستعلامات وبس.
 */

export type ConvertInput = {
  memberId: number;
  /** الاسم كما صحّحه الأدمن بالبوب-أب. */
  name: string;
  /** الاسم العبري — مقترح آلياً وقابل للتعديل. */
  hebrewName: string;
  paid: boolean;
  /** رمز وسيلة الدفع من مورنينج، أو `null` لغير الدافع. */
  method: number | null;
  /** دفعة مورنينج اللي وثّقها الأدمن من بين الاحتمالات. */
  paymentId: number | null;
  /** المنتجات المختارة — بتنحفظ كملصقات. */
  products: string[];
  /**
   * دفعة كلين اللي انضمّت إلها — مجموعة الدفعة، مش رقم المسار.
   *
   * `null` = بلا دفعة الآن، وهاد قرار صالح: ممكن تكون دفعتها لسّه ما
   * انفتحت. الانضمام للمجموعة هو كل اللي بيلزم — المسار بياخدها
   * لحاله بأول tick وبيبعتلها الاستمارة.
   */
  cleanGroupId?: number | null;
  /**
   * مجموعة الدفعة اللي استمارتها بدها تتعلّم أعمدة المنتَج.
   *
   * بتنشتق من `cleanGroupId` لو ما انبعتت. بتنبعت لحالها لما تكون
   * المنتسبة **أصلاً** بالمجموعة — زي الضمّ على مسار — فما في داعي
   * نضمّها من جديد عشان نلاقي استمارتها.
   */
  formGroupId?: number | null;
  /**
   * هل بيقدر يربط دفعة أصلاً. الدفاتر دخل أفكار — المدرّبة بتحوّل، بس
   * ما بتمسّ مورنينج. بيتقرّر بالمسار من `income.view`، مش من الطلب.
   */
  mayLinkPayment: boolean;
};

export type ConvertResult =
  | {
      ok: true;
      member: Member;
      labels: string[];
      linkedPayment: boolean;
      cleanPath: string | null;
      /** أعمدة تقرير الاستمارات اللي انعلّمت «نعم» لحالها. */
      marked: string[];
    }
  | { ok: false; error: string };

export function convertToMember(input: ConvertInput, byUserId: number): ConvertResult {
  const existing = getMember(input.memberId);
  if (!existing) {
    return { ok: false, error: "هذا الشخص غير موجود." };
  }

  const name = input.name.trim();
  if (!name) {
    return { ok: false, error: "الاسم مطلوب." };
  }

  // 🔒 من اللائحة وبس. `ensureManagedLabel` بتعمل الملصق إذا مش موجود،
  // فنص حر هون معناه إنّ أي طلب بيقدر يخترع ملصقات أو يصطدم بملصقات
  // المنظومة. اللائحة بتوسّع بالكود، مش بالطلب.
  const allowed = new Set(PRODUCTS.map((product) => product.key));
  const products = input.products.map((item) => item.trim()).filter((item) => allowed.has(item));
  if (!products.length) {
    return { ok: false, error: "اختاري منتَجاً واحداً على الأقل من اللائحة." };
  }

  // الاسم العبري: اللي كتبه الأدمن بيغلب، وإذا تركه فاضي بنقترح.
  const hebrew = input.hebrewName.trim() || hebrewNameFor(name);

  /**
   * 🔑 الربط **قبل** إعادة التسمية، وعلى اللقطة `existing`.
   *
   * المطابقة بالاسم بتقرا اسم المنتسب المخزّن. لو ربطنا بعد التحديث —
   * أو حتى لو استعملنا `input.name` — بيصير الطلب نفسه بيقدر يسمّي
   * الشخص باسم صاحب دفعة تانية وبعدين «يلاقيها». القرار بينبنى على
   * بيانات اللي بيبعت الطلب ما بيقدر يغيّرها بنفس الطلب.
   */
  const linkedPayment =
    input.mayLinkPayment && input.paymentId && isCandidateFor(existing, input.paymentId)
      ? linkPayment(input.paymentId, input.memberId)
      : false;

  const db = getDb();
  db.exec("BEGIN");
  try {
    db.prepare(
      `UPDATE members
          SET name = ?, hebrew_name = ?, stage = 'member',
              became_member_at = COALESCE(became_member_at, CURRENT_TIMESTAMP)
        WHERE id = ?`
    ).run(name, hebrew, input.memberId);

    for (const product of products) {
      // الملصق بينعمل إذا مش موجود (قرار وسام 01.11) — المنتَج بيصير
      // مرئي على المحادثة فوراً بلا ما حدا يجهّز شي مسبقاً.
      const label = ensureManagedLabel(product, "path");
      addLabel(input.memberId, label.id, true);
    }

    // الانضمام لدفعة كلين — بنفس الترانزكشن.
    //
    // 🔑 **`OR IGNORE` لأنها ممكن تكون بالمجموعة خلص** (انضافت بالإيد
    // قبل التحويل)، وهاد مش خطأ بيلغي التحويل.
    if (input.cleanGroupId) {
      db.prepare("INSERT OR IGNORE INTO member_groups (member_id, group_id) VALUES (?, ?)").run(
        input.memberId,
        input.cleanGroupId
      );
    }

    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    return { ok: false, error: error instanceof Error ? error.message : "ما زبط التحويل." };
  }

  // الربط برّا الترانزكشن: فشله ما بيستاهل يلغي التحويل كله — الدفعة
  // بتنربط بعدين، والمنتسب صار منتسب.
  void byUserId;

  /*
   * تعليم أعمدة تقرير الاستمارات — **برّا الترانزكشن بالمقصود.**
   * المنتسبة صارت منتسبة وملصقاتها انحطّت؛ لو ما لقينا استمارتها أو
   * فشل التعليم، هاد نقص بالتقرير بينتعبّى بالإيد، مش سبب يرجّع
   * التحويل كله لورا.
   */
  /*
   * 🔑 **والصف بينفتح قبل التعليم.** التحويل من المحادثة بيضمّ المنتسبة
   * لدفعة كلين — وإذا ما سجّلت بالاستمارة ما كان إلها صف بالتقرير، يعني
   * «نعم» ما لاقت وين تنكتب والتعليم بيروح بالهوا. الضمّ من صفحة المسار
   * بيفتح صفّه بـ`joinMembers`؛ هاد هو نفس الشي للمسار التاني.
   */
  const reportGroup = input.formGroupId ?? input.cleanGroupId ?? null;
  const person = getMember(input.memberId);
  if (reportGroup && person) {
    ensureSubmissionForMember({
      memberId: person.id,
      groupId: reportGroup,
      name: person.name,
      phone: person.phone,
      city: person.city
    });
  }

  const marks = new Set<NoteKey>();
  for (const key of products) {
    for (const mark of PRODUCTS.find((product) => product.key === key)?.marks ?? []) {
      marks.add(mark);
    }
  }
  const marked = marks.size
    ? markNotesForMember(input.memberId, [...marks], reportGroup)
    : [];

  const cleanPath = input.cleanGroupId
    ? ((db.prepare("SELECT name FROM groups WHERE id = ?").get(input.cleanGroupId) as { name: string } | undefined)
        ?.name ?? null)
    : null;
  return { ok: true, member: getMember(input.memberId)!, labels: products, linkedPayment, cleanPath, marked };
}
