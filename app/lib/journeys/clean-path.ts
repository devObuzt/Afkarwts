import { getDb } from "../db";
import { createForm } from "../forms/store";
import { getJourney, listSteps } from "./store";

/**
 * فتح دفعة كلين بكبسة.
 *
 * دفعة كلين تلات إشي مربوطين: **مجموعة** فيها المنتسبات، **استمارة**
 * بتجمع معلوماتهن، و**مسار** بيبعت رسائل الأسبوع. كانوا بينفتحوا من
 * تلات شاشات بالإيد، وبينهن فخّ بيوقع كل دفعة: تاريخ المرساة.
 *
 * 🔑 **المرساة مش يوم البداية — هي الأحد اللي قبله.** أسبوع المسار
 * أسبوع تقويمي (أحد ← سبت) بينعدّ من الأسبوع اللي فيه المرساة، وأول
 * رسالة بالمسار يوم **أربعاء الأسبوع الأول** — يعني الأربعاء اللي قبل
 * الأحد. فلو انحطّت المرساة على يوم البداية نفسه، أسبوع كلين بيصير
 * الأسبوع الأول وأول رسالة بتطلع أربعاء **وسط** الكلين بدل ما تطلع
 * قبله بأربع أيام. دفعة 15.11 مرساتها 12.11 بالإيد، وهاد اللي لازم
 * ينحسب لحاله.
 *
 * فالزر بياخد **يوم البداية** (أحد) ويطلّع المرساة منه.
 */

/** البداية دايماً أحد — قاعدة أفكار، مش افتراضنا. */
export const START_WEEKDAY = 0;

export type OpenCleanPath = {
  journeyId: number;
  groupId: number;
  formId: number | null;
  /** توكن الاستمارة — اللي بينبعت كقيمة لزر الرابط بالقالب. */
  formToken: string | null;
  /** يوم بداية الكلين (أحد) — مش المرساة. */
  startDate: string;
  name: string;
  status: string;
  members: number;
};

/** اليوم اللي بالأسبوع، بتوقيت التقويم بلا منطقة زمنية. */
function weekdayOf(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function shiftDays(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day) + days * 86400000).toISOString().slice(0, 10);
}

export function isStartDate(iso: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(weekdayOf(iso)) && weekdayOf(iso) === START_WEEKDAY;
}

/**
 * المرساة من يوم البداية: الأحد اللي قبله.
 *
 * أي يوم من الأسبوع السابق بيعطي نفس النتيجة (الحسبة بتفتح الأسبوع من
 * أحده)، والأحد أنضفهن لأنه بيخلّي «أسبوع 2 = أسبوع الكلين» دايماً.
 */
export function anchorForStart(startDate: string) {
  return shiftDays(startDate, -7);
}

/** يوم البداية من مرساة محفوظة — عكس `anchorForStart`. */
export function startFromAnchor(anchorDate: string) {
  return shiftDays(anchorDate, 7 - weekdayOf(anchorDate));
}

/** «كلين 13.12» — زي ما وسام بيسمّيهن. */
export function cleanPathName(startDate: string) {
  const [, month, day] = startDate.split("-");
  return `كلين ${Number(day)}.${Number(month)}`;
}

/** تمبلت مسار كلين، أو `null` لما ما حدا حدّده. */
export function cleanTemplateId() {
  const row = getDb()
    .prepare("SELECT id FROM journey_templates WHERE role = 'clean' AND archived_at IS NULL ORDER BY id DESC LIMIT 1")
    .get() as { id: number } | undefined;
  return row?.id ?? null;
}

export function setCleanTemplate(templateId: number) {
  const db = getDb();
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE journey_templates SET role = '' WHERE role = 'clean'").run();
    db.prepare("UPDATE journey_templates SET role = 'clean' WHERE id = ?").run(templateId);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/**
 * دفعات كلين اللي بعدها شغّالة — اللي بينعرضوا وقت تحويل منتسبة.
 *
 * «المفتوحة» = مسودّة أو شغّالة. المنتهي والموقوف ما بينعرضوا: انضمام
 * لدفعة خلصت معناه رسائل ما بتطلع واستمارة ما حدا بيقراها.
 */
export function listOpenCleanPaths(): OpenCleanPath[] {
  const rows = getDb()
    .prepare(
      `SELECT j.id, j.group_id, j.form_id, j.anchor_date, j.status, g.name, f.token,
              (SELECT COUNT(*) FROM member_groups mg WHERE mg.group_id = j.group_id) AS members
         FROM journeys j
         JOIN groups g ON g.id = j.group_id
    LEFT JOIN forms f ON f.id = j.form_id
        WHERE j.kind = 'clean' AND j.status IN ('draft', 'active')
        ORDER BY j.anchor_date DESC, j.id DESC`
    )
    .all() as Array<{
    id: number;
    group_id: number;
    form_id: number | null;
    anchor_date: string;
    status: string;
    name: string;
    token: string | null;
    members: number;
  }>;

  return rows.map((row) => ({
    journeyId: row.id,
    groupId: row.group_id,
    formId: row.form_id,
    formToken: row.token,
    startDate: startFromAnchor(row.anchor_date),
    name: row.name,
    status: row.status,
    members: row.members
  }));
}

export type OpenCleanResult =
  | { ok: true; journeyId: number; groupId: number; formId: number; token: string; name: string; anchorDate: string }
  | { ok: false; error: string };

/**
 * بتفتح المجموعة والاستمارة والمسار معاً.
 *
 * ⚠️ **بترانزكشن وحدة.** دفعة نصّها مفتوحة — مجموعة بلا استمارة، أو
 * مسار على مجموعة مش موجودة — أسوأ من ولا دفعة: الشاشة بتعرضها وحدا
 * بيضيف عليها منتسبات وما حدا بياخد استمارة.
 */
export function openCleanPath(input: { startDate: string }): OpenCleanResult {
  const startDate = input.startDate.trim();
  if (!isStartDate(startDate)) {
    return { ok: false, error: "تاريخ البداية لازم يكون يوم أحد — مسار كلين بيبلش الأحد." };
  }

  const templateId = cleanTemplateId();
  if (!templateId) {
    return { ok: false, error: "ما في تمبلت محدّد كمسار كلين. حدّديه من شاشة المسارات أولاً." };
  }

  if (!listSteps(templateId).length) {
    return { ok: false, error: "تمبلت مسار كلين بلا خطوات — ما في إشي ينبعت." };
  }

  const name = cleanPathName(startDate);
  const db = getDb();

  // 🔑 الفحص قبل الترانزكشن عشان الرسالة تكون مفهومة. اسم المجموعة
  // `UNIQUE` بالسكيما، فالتضارب بينكشف بأي حال — بس كـ«قيد انكسر».
  const clash = db.prepare("SELECT id FROM groups WHERE name = ?").get(name) as { id: number } | undefined;
  if (clash) {
    return { ok: false, error: `في مجموعة اسمها «${name}» خلص. إذا هاي نفس الدفعة استعمليها، وإذا لأ غيّري التاريخ.` };
  }

  const anchorDate = anchorForStart(startDate);

  db.exec("BEGIN");
  try {
    const groupId = Number(
      db.prepare("INSERT INTO groups (name, kind) VALUES (?, 'batch')").run(name).lastInsertRowid
    );

    // الاستمارة بتنعمل من تمبلت كلين — نفس الأسئلة اللي بتعبّيها الدفعة
    // اليوم، بلا ما حدا يعيد بناءهن.
    const form = createForm({ name: `${name} — استمارة`, groupId, fromTemplate: true });

    const journeyId = Number(
      db
        .prepare("INSERT INTO journeys (template_id, group_id, anchor_date, kind, form_id) VALUES (?, ?, ?, 'clean', ?)")
        .run(templateId, groupId, anchorDate, form.id).lastInsertRowid
    );

    db.exec("COMMIT");
    return { ok: true, journeyId, groupId, formId: form.id, token: form.token, name, anchorDate };
  } catch (error) {
    db.exec("ROLLBACK");
    return { ok: false, error: error instanceof Error ? error.message : "ما زبط فتح الدفعة." };
  }
}

/** استمارة دفعة كلين، أو `null` لما تكون الدفعة مش كلين أو بلا استمارة. */
export function cleanPathForm(journeyId: number) {
  const journey = getJourney(journeyId);
  if (!journey) {
    return null;
  }
  const row = getDb().prepare("SELECT kind, form_id FROM journeys WHERE id = ?").get(journeyId) as
    | { kind: string; form_id: number | null }
    | undefined;
  return row?.kind === "clean" && row.form_id ? row.form_id : null;
}
