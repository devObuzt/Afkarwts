import { getDb, getMember } from "../db";
import { eraseMember } from "./erase";

/**
 * حذف جهات اتصال بالجملة — **معاينة أولاً، وبعدين تنفيذ.**
 *
 * طلب وسام (17.12): «أمحاهم كلهم ككونتاكت، مثلاً زي التستات، أقدر
 * أمحيها يعني شيلها من الداتا». الفحص على الإنتاج بيخلّف صفوف تجربة،
 * وما كان في طريقة تشيلهن غير وحدة وحدة من المحادثة.
 *
 * 🔑 **الحارس مش كتابة ولا تأكيد — هو معرفة شو بينضيع.** تأكيد بكبسة
 * بيتكبس بالعادة؛ لهيك الطلب بيمرق مرتين: المرة الأولى بترجّع لكل
 * واحد شو معلّق فيه (رسائل · دفعات · مجموعات · استمارات · مسارات
 * شغّالة)، والشاشة بتعرضهن، والمرة التانية بس هي اللي بتمحي.
 *
 * 🔒 **واللي معه دفعة أو مسار شغّال بينرفض** — هاي العلامتين اللي
 * بيفرقوا منتسبة حقيقية عن صف تجربة، والصف التجريبي ما بيحمل ولا
 * وحدة منهن. `force` بيتجاوزهن، بس لازم ينطلب بوعي.
 */
export type EraseImpact = {
  id: number;
  name: string;
  phone: string;
  messages: number;
  payments: number;
  groups: number;
  submissions: number;
  activePaths: number;
  /** سبب الرفض، أو `""` لما يكون نظيف. */
  blocked: string;
};

function countOf(sql: string, memberId: number) {
  return (getDb().prepare(sql).get(memberId) as { n: number }).n;
}

export function eraseImpact(memberId: number): EraseImpact | null {
  const member = getMember(memberId);
  if (!member) {
    return null;
  }

  const messages = countOf("SELECT COUNT(*) AS n FROM messages WHERE member_id = ?", memberId);
  const payments = countOf("SELECT COUNT(*) AS n FROM payments WHERE member_id = ?", memberId);
  const groups = countOf("SELECT COUNT(*) AS n FROM member_groups WHERE member_id = ?", memberId);
  const submissions = countOf(
    "SELECT COUNT(*) AS n FROM form_submissions WHERE member_id = ?",
    memberId
  );
  const activePaths = countOf(
    "SELECT COUNT(*) AS n FROM journey_enrollments WHERE member_id = ? AND state = 'active'",
    memberId
  );

  const reasons: string[] = [];
  if (payments) {
    reasons.push(payments === 1 ? "إلها دفعة بمورنينج" : `إلها ${payments} دفعات بمورنينج`);
  }
  if (activePaths) {
    reasons.push("على مسار شغّال");
  }

  return {
    id: member.id,
    name: member.name,
    phone: member.phone,
    messages,
    payments,
    groups,
    submissions,
    activePaths,
    blocked: reasons.join(" · ")
  };
}

/**
 * أكثر من هيك بالطلب الواحد = مرفوض.
 *
 * مش حدّ تقني — صفحة المنتسبين بتعرض ٥٠ بالمرة، فاللي بينختار من
 * الشاشة ما بيوصل أكثر. طلب فيه ألف معرّف إجاه من مطرح تاني.
 */
export const ERASE_MANY_LIMIT = 50;

export type EraseManyResult = {
  deleted: Array<{ id: number; name: string; phone: string; messages: number; payments: number; files: number }>;
  skipped: Array<{ id: number; name: string; phone: string; reason: string }>;
};

/** بتمحي اللي مش ممنوع، وبترجّع اللي انمحى واللي انترك وليش. */
export function eraseMany(ids: number[], options: { force?: boolean } = {}): EraseManyResult {
  const result: EraseManyResult = { deleted: [], skipped: [] };

  for (const id of ids) {
    const impact = eraseImpact(id);
    if (!impact) {
      result.skipped.push({ id, name: "", phone: "", reason: "مش موجود." });
      continue;
    }
    if (impact.blocked && !options.force) {
      result.skipped.push({ id, name: impact.name, phone: impact.phone, reason: impact.blocked });
      continue;
    }

    // الرقم بيجي من القاعدة مش من الطلب: `eraseMember` بتفحص المطابقة،
    // والمعاينة اللي شافها المستخدم انبنت على نفس الصف.
    const done = eraseMember(id, impact.phone);
    if (!done.ok) {
      result.skipped.push({ id, name: impact.name, phone: impact.phone, reason: done.error });
      continue;
    }
    result.deleted.push({
      id,
      name: done.name,
      phone: done.phone,
      messages: done.messages,
      payments: done.payments,
      files: done.files
    });
  }

  return result;
}
