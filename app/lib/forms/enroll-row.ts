import { getDb } from "../db";
import { listFields } from "./store";

/**
 * صفّ المنتسب بتقرير الاستمارات — حتى لو ما عبّى الاستمارة أبداً.
 *
 * 🔑 **قرار وسام (17.12): «إضافة منتسب للمسار هي إضافة كمان لتقرير
 * الاستمارات».** التقرير ما عاد «مين سجّل» — صار **أساس المعلومات لكل
 * مين على المسار**: الاستمارة مصدر أغلب الخانات، بس فيه خانات بتيجي من
 * برّاها (أوشن · شيبر · الاسم بالعبري · البلد · شركة التوصيل…). واللي
 * انضاف بالإيد كان بينوجد بالمسار وبلا صف بالتقرير — يعني موجود
 * بالمنظومة ومفقود عن الورقة اللي أفكار بتشتغل عليها.
 *
 * الصف بينولد **فاضي**: اللي بنعرفه بينكتب، والباقي بيضل فاضي لحد ما
 * ينعرف. فاضي ≠ غلط — فاضي معناها «لسّه ما انعرف».
 */

/**
 * استمارة المجموعة.
 *
 * المفتوحة بتسبق المسكّرة: الدفعة الشغّالة هي اللي بينضاف عليها، ولو
 * أخدنا الأحدث وبس كان صفّ اليوم بيروح على استمارة مسكّرة لو حدا فتح
 * وحدة جديدة وسكّرها.
 */
export function formForGroup(groupId: number): number | null {
  const row = getDb()
    .prepare(
      `SELECT id FROM forms
        WHERE group_id = ?
        ORDER BY (status = 'open') DESC, created_at DESC, id DESC
        LIMIT 1`
    )
    .get(groupId) as { id: number } | undefined;
  return row?.id ?? null;
}

export type EnrollRow = { submissionId: number; created: boolean };

/**
 * بتتأكد إنّ للمنتسب صفّ بتقرير استمارة هالمجموعة، وبتعمله إذا ناقص.
 *
 * 🔒 **ما بتعمل صفّ تاني لحدا إله صف.** المطابقة على المعرّف **أو
 * الرقم**: اللي سجّلت بالاستمارة وبعدها انضافت بالإيد صفّها موجود
 * وناقصه الربط وبس — وصفّ تاني بنفس الرقم بيطلع «مكرّر» بالتقرير
 * وبيخلّي أفكار تشطب وحدة من التنتين.
 *
 * بترجّع `null` لما المجموعة بلا استمارة — مسار مش كلين مثلاً. وهاد
 * مش فشل: ما في تقرير ينضاف عليه أصلاً.
 */
export function ensureSubmissionForMember(input: {
  memberId: number;
  groupId: number;
  /**
   * استمارة الدفعة نفسها لما نعرفها.
   *
   * 🔑 **المسار بيقول استمارته، ما منستنتجها من المجموعة.** المجموعة
   * ممكن تحمل أكتر من استمارة (دفعة سابقة + دفعة اليوم)، و`formForGroup`
   * بتختار وحدة بترتيب — فصفّ المنضمّ بيقدر ينزل على استمارة تانية غير
   * اللي المسار بيعرضها بالتقرير، وبيختفي عن الورقة اللي أفكار شغّالة
   * عليها. الاستنتاج بيضل للمسارات اللي بلا استمارة مربوطة.
   */
  formId?: number | null;
  name: string;
  phone: string;
  city?: string;
}): EnrollRow | null {
  const formId = input.formId ?? formForGroup(input.groupId);
  if (!formId) {
    return null;
  }

  const db = getDb();
  const held = db
    .prepare(
      `SELECT id, member_id FROM form_submissions
        WHERE form_id = ?
          AND state <> 'rejected'
          AND (member_id = ? OR (phone <> '' AND phone = ?))
        ORDER BY id
        LIMIT 1`
    )
    .get(formId, input.memberId, input.phone) as { id: number; member_id: number | null } | undefined;

  if (held) {
    if (held.member_id === null) {
      db.prepare("UPDATE form_submissions SET member_id = ? WHERE id = ?").run(input.memberId, held.id);
    }
    return { submissionId: held.id, created: false };
  }

  /*
   * `added` مش `new`: `new` معناها «بانتظار المراجعة» وبتوقّع بطابور
   * التسجيلات اللي لازم حدا يقرّر عنها — وهاد قرار انأخذ خلص، الواحد
   * انضاف للمسار بالإيد.
   */
  const result = db
    .prepare(
      `INSERT INTO form_submissions (form_id, state, source, member_id, name, phone, city, handled_at)
            VALUES (?, 'added', 'manual', ?, ?, ?, ?, CURRENT_TIMESTAMP)`
    )
    .run(formId, input.memberId, input.name, input.phone, input.city ?? "");

  const submissionId = Number(result.lastInsertRowid);

  /*
   * 🔑 **اللي بنعرفه بينكتب كإجابة على سؤال الاستمارة نفسه**، مش كحقل
   * جانبي. أعمدة الجدول بتتبنى من أسئلة الاستمارة — فصفّ بلا إجابات
   * بيطلع **بلا اسم ولا تلفون** بالتقرير، سطر فاضي ما حدا بيعرف مين
   * هو. وهيك كمان بينعدّل بمكانه زي أي إجابة تانية.
   */
  const known: Record<string, string> = {
    name: input.name,
    phone: input.phone,
    city: input.city ?? ""
  };
  const insert = db.prepare(
    "INSERT INTO form_answers (submission_id, field_id, label, value) VALUES (?, ?, ?, ?)"
  );
  for (const field of listFields(formId)) {
    const value = field.mapsTo ? known[field.mapsTo] : "";
    if (value) {
      insert.run(submissionId, field.id, field.label, value);
    }
  }

  return { submissionId, created: true };
}
