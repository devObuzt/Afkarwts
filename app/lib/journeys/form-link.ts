import { createMessage, getDb, getMember, updateMessageStatus } from "../db";
import { getForm } from "../forms/store";
import { listWhatsAppTemplates, renderTemplateBody, sendWhatsAppTemplate } from "../whatsapp";
import { startFromAnchor } from "./clean-path";

/**
 * رابط استمارة الدفعة بينبعت للمنتسبة لما تنضم.
 *
 * منتسبة انضمّت لدفعة كلين بدها تعبّي الاستمارة قبل ما يبلش الأسبوع —
 * معلوماتها الصحية وعنوانها لتوصيل العصائر. كان حدا يبعت الرابط
 * بالإيد لكل وحدة؛ أسا بينبعت لحاله مرة وحدة لكل انضمام.
 *
 * 🔴 **برا نافذة الـ24 ساعة النص الحر بيضيع بصمت** — ميتا بتقبل الطلب
 * وبترجّع `wamid` وبعدين بترمي الرسالة. فالرابط بيروح بقالب معتمد
 * وبس: `clean_form_link`.
 *
 * 🔑 **والقالب لازم يكون APPROVED وقت الإرسال، مش وقت ما كتبنا الكود.**
 * قالب PENDING بيرجّع خطأ لكل إرسالة — ولو عدّينا الفشل كـ«انبعتت»
 * بتضيع المنتسبة بلا استمارة وبلا أثر. فالحارس: ما في قالب معتمد = ما
 * بنحاول ولا بنكتب صفّ، والانضمام بيضل مستحق فيُبعت لما يُعتمد.
 */

export const FORM_LINK_TEMPLATE = "clean_form_link";
export const FORM_LINK_LANGUAGE = "ar";

function base() {
  return (process.env.PUBLIC_BASE_URL || "https://www.afkarheartbeat.com").replace(/\/+$/, "");
}

export function formLink(token: string) {
  return `${base()}/f/${token}`;
}

/** «13.12» — زي ما بتنقرا بالرسالة. */
export function startLabel(startDate: string) {
  const [, month, day] = startDate.split("-");
  return `${Number(day)}.${Number(month)}`;
}

export type OwedFormLink = {
  enrollmentId: number;
  memberId: number;
  formId: number;
  token: string;
  startDate: string;
};

/**
 * مين مستحق رابط استمارة ولمّا بعد ياخده.
 *
 * بس دفعات `kind = 'clean'` — المسارات القديمة (كلين 15.11 و142
 * منتسبة عبّوا استمارتهن خلص) ما بتنلمس أبداً.
 *
 * 🔴 **واللي عبّت الاستمارة خلص ما بتستحق رابطها.** «استحقاق» كان
 * معناه «إحنا ما بعتناه» وبس (`journey_form_sends`) — ولمّا صار ينفع
 * تنفتح دفعة على **استمارة موجودة**، صار هاد غلط بالمعنى: دفعة
 * «Clean 13.12» رابطها انبعت بالإيد و٤٤ منتسبة عبّوه، فأول تشغيلة
 * للمسار كانت رح تبعتلهن الرابط من جديد.
 *
 * 🔒 **والمطابقة بالمعرّف، والتلفون بس من تسليم مفروز.** التسليم
 * الجديد تلفونه **مكتوب بإيد اللي عبّى** والرابط بيوصل بالواتساب — فأي
 * حدا بيقدر يعبّي برقم غيره، ولو كنّا نسكّت على تلفون غير مفروز كان
 * بيقدر يمنع رابط منتسبة حقيقية. التسليم المفروز (`added`) مربوط
 * بمنتسبة على إيد الطقم، فهو مطابقة احتياطية إذا تغيّر الرقم.
 */
export function owedFormLinks(journeyId: number): OwedFormLink[] {
  const rows = getDb()
    .prepare(
      `SELECT e.id AS enrollmentId, e.member_id AS memberId, j.form_id AS formId,
              f.token, j.anchor_date AS anchorDate
         FROM journey_enrollments e
         JOIN journeys j ON j.id = e.journey_id
         JOIN forms f ON f.id = j.form_id
         JOIN members m ON m.id = e.member_id
    LEFT JOIN journey_form_sends s ON s.enrollment_id = e.id
    LEFT JOIN journey_form_skips k ON k.enrollment_id = e.id
        WHERE e.journey_id = ?
          AND j.kind = 'clean'
          AND e.state = 'active'
          AND s.enrollment_id IS NULL
          -- قرار الطقم وقت الإضافة: «ما تبعتلها الرابط».
          AND k.enrollment_id IS NULL
          AND NOT EXISTS (
                SELECT 1 FROM form_submissions fs
                 WHERE fs.form_id = j.form_id
                   AND fs.state <> 'rejected'
                   -- 🔴 **اللي انفتحلها صفّ بالضمّ لسّه ما عبّت.** الصفّ
                   -- بينفتح لكل منضمّ (وسام 17.12)، فلو حسبناه تعبئة
                   -- كان ولا وحدة بتاخد رابط الاستمارة من هون ورايح.
                   AND fs.source = 'form'
                   AND (
                         fs.member_id = e.member_id
                         OR (fs.state = 'added' AND fs.phone <> '' AND fs.phone = m.phone)
                       )
              )
        ORDER BY e.id`
    )
    .all(journeyId) as Array<{
    enrollmentId: number;
    memberId: number;
    formId: number;
    token: string;
    anchorDate: string;
  }>;

  return rows.map((row) => ({
    enrollmentId: row.enrollmentId,
    memberId: row.memberId,
    formId: row.formId,
    token: row.token,
    startDate: startFromAnchor(row.anchorDate)
  }));
}

/**
 * حالة روابط الاستمارة بدفعة — ومين ما وصلها.
 *
 * 🔴 **«انبعت» بتنكتب لما ميتا تقبل الطلب، والفشل بيجي بعدين.** الرد
 * الأول بيقول «قبلت»، وحالة «failed» بتوصل بالويبهوك بعد ثواني — فصفّ
 * `journey_form_sends` بيضل `sent` بينما الرسالة ماتت. صار بكلين 17.1
 * (25.12): 10 روابط «انبعتت»، تنتين منهن ما وصلوا لأنّ الرقم ناقص رقم
 * (`+9728482963` و`+9725344915` — سبع خانات بعد 972 بدل تسع)، وولا
 * إشي بالشاشة بيقول هيك.
 */
/**
 * حالة رابط الاستمارة **لكل منتسبة** — الجواب على «مين وصلته ومين لأ».
 *
 * 🔑 **«عبّت» بتسبق كل إشي.** اللي عبّت الاستمارة خلّصت، مهما كانت
 * حالة الرسالة عندها (وبتقدر تكون عبّت من رابط حدا بعتهولها بالإيد).
 * وبعدها بتنقرا الرسالة نفسها: قرأتها، وصلتها، لسّه طالعة، ولا ماتت.
 *
 * ⚠️ **«ما انبعت» مش نفس «فشل»:** الأولى مستحقة ورح تنبعت بالتيك
 * الجاي، والتانية انتهت وبدها تدخّل بشري (الرقم).
 */
export type MemberLinkState = "filled" | "read" | "delivered" | "sent" | "failed" | "waiting";

export function formLinkByEnrollment(journeyId: number): Map<number, MemberLinkState> {
  const rows = getDb()
    .prepare(
      `SELECT e.id AS enrollmentId, s.state AS sendState, msg.status AS msgStatus,
              EXISTS (
                SELECT 1 FROM form_submissions fs
                 WHERE fs.form_id = j.form_id
                   AND fs.state <> 'rejected'
                   AND fs.source = 'form'
                   AND (
                         fs.member_id = e.member_id
                         OR (fs.state = 'added' AND fs.phone <> '' AND fs.phone = m.phone)
                       )
              ) AS filled
         FROM journey_enrollments e
         JOIN journeys j ON j.id = e.journey_id
         JOIN members m ON m.id = e.member_id
    LEFT JOIN journey_form_sends s ON s.enrollment_id = e.id
    LEFT JOIN messages msg ON msg.id = s.message_id
        WHERE e.journey_id = ?
          AND j.kind = 'clean'`
    )
    .all(journeyId) as Array<{
    enrollmentId: number;
    sendState: string | null;
    msgStatus: string | null;
    filled: number;
  }>;

  const state = new Map<number, MemberLinkState>();
  for (const row of rows) {
    if (row.filled) {
      state.set(row.enrollmentId, "filled");
      continue;
    }
    if (row.sendState === null) {
      state.set(row.enrollmentId, "waiting");
      continue;
    }
    if (row.sendState === "failed" || row.msgStatus === "failed") {
      state.set(row.enrollmentId, "failed");
      continue;
    }
    state.set(
      row.enrollmentId,
      row.msgStatus === "read" ? "read" : row.msgStatus === "delivered" ? "delivered" : "sent"
    );
  }
  return state;
}

export type FormLinkState = {
  reached: number;
  failed: Array<{ memberId: number; name: string; phone: string }>;
};

export function formLinkState(journeyId: number): FormLinkState {
  const rows = getDb()
    .prepare(
      `SELECT mem.id AS memberId, mem.name, mem.phone, s.state AS sendState, m.status AS msgStatus
         FROM journey_form_sends s
         JOIN journey_enrollments e ON e.id = s.enrollment_id
         JOIN members mem ON mem.id = e.member_id
    LEFT JOIN messages m ON m.id = s.message_id
        WHERE e.journey_id = ?
     ORDER BY s.attempted_at`
    )
    .all(journeyId) as Array<{ memberId: number; name: string; phone: string; sendState: string; msgStatus: string | null }>;

  const failed = rows.filter((row) => row.sendState === "failed" || row.msgStatus === "failed");
  return {
    reached: rows.length - failed.length,
    failed: failed.map((row) => ({ memberId: row.memberId, name: row.name, phone: row.phone }))
  };
}

/**
 * رابط استمارة فشل على رقم **انتصلّح بعدها** بينبعت من جديد.
 *
 * نفس منطق `reopenFailedSendsOnNewNumbers` للرسائل — وما كان مطبّق على
 * روابط الاستمارة: صفّ موجود بـ`journey_form_sends` بيشيل المنتسبة من
 * المستحقين للأبد، حتى لو الرسالة ماتت والرقم انتصلّح بعدها.
 *
 * 🔒 **بالرقم المتبدّل وبس** — مش بأي فشل. إعادة المحاولة على نفس
 * الرقم الغلط بتفشل كل خمس دقايق للأبد، وبتخلّي ميتا تشوف طقم إرسال
 * بيدقّ على رقم ميّت.
 */
export function reopenFailedFormLinksOnNewNumbers() {
  const db = getDb();
  const stale = db
    .prepare(
      `SELECT s.enrollment_id AS enrollmentId
         FROM journey_form_sends s
         JOIN journey_enrollments e ON e.id = s.enrollment_id
         JOIN journeys j ON j.id = e.journey_id
         JOIN members mem ON mem.id = e.member_id
         JOIN messages m ON m.id = s.message_id
        WHERE j.status = 'active'
          AND e.state = 'active'
          AND (s.state = 'failed' OR m.status = 'failed')
          AND m.sent_to_phone IS NOT NULL
          AND m.sent_to_phone <> mem.phone`
    )
    .all() as Array<{ enrollmentId: number }>;

  for (const row of stale) {
    db.prepare("DELETE FROM journey_form_sends WHERE enrollment_id = ?").run(row.enrollmentId);
  }

  return { reopened: stale.length };
}

function record(input: { enrollmentId: number; formId: number; state: "sent" | "failed"; messageId?: number | null; error?: string | null }) {
  getDb()
    .prepare(
      `INSERT INTO journey_form_sends (enrollment_id, form_id, state, message_id, error)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (enrollment_id) DO UPDATE SET
         state = excluded.state, message_id = excluded.message_id, error = excluded.error,
         attempted_at = CURRENT_TIMESTAMP`
    )
    .run(input.enrollmentId, input.formId, input.state, input.messageId ?? null, input.error ?? null);
}

/** هل القالب معتمد عند ميتا الآن. `null` لما اللائحة ما وصلت. */
export async function formTemplateApproved() {
  try {
    const templates = await listWhatsAppTemplates({ includeUnapproved: true });
    const match = templates.find((item) => item.name === FORM_LINK_TEMPLATE);
    return match ? match.status === "APPROVED" : false;
  } catch {
    // اللائحة بتيجي على الشبكة. «ما بنعرف» معناها ما بنبعت — مش
    // بنفترض إنه معتمد.
    return null;
  }
}

/**
 * بتبعت الروابط المستحقة لدفعة.
 *
 * الفشل **ما بيوقّف المسار**: المنتسبة بتضل بدفعتها وبتاخد رسائل
 * الأسبوع، والفشل بينكتب عشان حدا يشوفه ويبعت الرابط بالإيد. مسار
 * `journey_sends` بيوقّف الانضمام عند الفشل — وهاد صح لرسالة برنامج،
 * وغلط لرابط استمارة.
 */
export async function sendOwedFormLinks(journeyId: number) {
  const owed = owedFormLinks(journeyId);
  if (!owed.length) {
    return { sent: 0, failed: 0, waiting: 0 };
  }

  const approved = await formTemplateApproved();
  if (approved !== true) {
    // مستحق وبينتظر — بلا صفّ، فبينبعت لحاله لما القالب يُعتمد.
    return { sent: 0, failed: 0, waiting: owed.length };
  }

  // بتنجاب مرة وحدة لكل دفعة، مش لكل منتسبة: لائحة القوالب طلب شبكة.
  const shapes = await listWhatsAppTemplates().catch(() => []);

  let sent = 0;
  let failed = 0;

  for (const item of owed) {
    const member = getMember(item.memberId);
    const form = getForm(item.formId);
    if (!member || !form) {
      record({ enrollmentId: item.enrollmentId, formId: item.formId, state: "failed", error: "المنتسبة أو الاستمارة مش موجودة." });
      failed += 1;
      continue;
    }

    const bodyParams = [startLabel(item.startDate)];

    // النسخة المحفوظة بتتعبّى زي ما استلمتها المنتسبة، وبينضاف الرابط
    // تحتها: المحادثة لازم تعرض اللي انبعت فعلاً مش قالب خام — والرابط
    // جوّا زر عند ميتا، فبلا هاد السطر ما بيبيّن بالمحادثة أبداً.
    const shape = shapes.find((entry) => entry.name === FORM_LINK_TEMPLATE);
    const body = `${renderTemplateBody(shape?.bodyText ?? "", bodyParams)}\n${formLink(form.token)}`.trim();
    const message = createMessage({
      memberId: member.id,
      direction: "outgoing",
      body,
      status: "pending",
      sendKey: FORM_LINK_TEMPLATE
    });

    try {
      const result = await sendWhatsAppTemplate(member, {
        name: FORM_LINK_TEMPLATE,
        language: FORM_LINK_LANGUAGE,
        bodyParams,
        urlButtonParams: [item.token]
      });
      updateMessageStatus(message.id, { status: "accepted", whatsappMessageId: result.messageId });
      record({ enrollmentId: item.enrollmentId, formId: item.formId, state: "sent", messageId: message.id });
      sent += 1;
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      updateMessageStatus(message.id, { status: "failed", error: text });
      record({ enrollmentId: item.enrollmentId, formId: item.formId, state: "failed", messageId: message.id, error: text });
      failed += 1;
    }
  }

  return { sent, failed, waiting: 0 };
}
