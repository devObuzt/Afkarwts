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
  | {
      ok: true;
      journeyId: number;
      groupId: number;
      formId: number;
      token: string;
      name: string;
      anchorDate: string;
      /** شو انفتح جديد وشو انستعمل موجود — بينكتب بالسجل. */
      reusedGroup: boolean;
      reusedForm: boolean;
      movedForm: boolean;
    }
  | { ok: false; error: string };

type GroupRow = { id: number; name: string; kind: string };
type FormRow = { id: number; name: string; group_id: number };

function asId(value: number | string | null | undefined) {
  const id = typeof value === "string" ? Number(value) : typeof value === "number" ? value : NaN;
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * المسار الشغّال على مجموعة — أي مسار، مش كلين وبس.
 *
 * 🔑 مجموعة وحدة = مسار واحد. مساران على نفس المجموعة معناهن إنّ كل
 * منتسبة فيها بتاخد طقمين رسائل، وما حدا بيشوف السبب من الشاشة.
 */
function journeyOnGroup(groupId: number) {
  const row = getDb()
    .prepare("SELECT id FROM journeys WHERE group_id = ? AND status IN ('draft', 'active') ORDER BY id DESC LIMIT 1")
    .get(groupId) as { id: number } | undefined;
  return row?.id ?? null;
}

/** المسار اللي ماخد هالاستمارة. */
function journeyOnForm(formId: number) {
  const row = getDb()
    .prepare("SELECT id FROM journeys WHERE form_id = ? AND status IN ('draft', 'active') ORDER BY id DESC LIMIT 1")
    .get(formId) as { id: number } | undefined;
  return row?.id ?? null;
}

export type CleanGroupOption = {
  id: number;
  name: string;
  kind: string;
  members: number;
  /** المسار الماخدها، أو `null` لما تكون فاضية. */
  journeyId: number | null;
};

export type CleanFormOption = {
  id: number;
  name: string;
  token: string;
  status: string;
  groupId: number;
  groupName: string;
  submissions: number;
  journeyId: number | null;
};

/**
 * اللي بينفع ينتخب وقت فتح دفعة.
 *
 * ⚠️ **مجموعات `batch` وبس.** `syncEnrollments` بترفض أي نوع تاني
 * **بصمت** — فمجموعة `path` بالّلائحة معناها دفعة بتنفتح وما بتسجّل ولا
 * منتسبة وما حدا بيعرف ليش.
 */
export function listCleanOptions(): { groups: CleanGroupOption[]; forms: CleanFormOption[] } {
  const db = getDb();

  const groups = db
    .prepare(
      `SELECT g.id, g.name, g.kind,
              (SELECT COUNT(*) FROM member_groups mg WHERE mg.group_id = g.id) AS members,
              (SELECT j.id FROM journeys j
                 WHERE j.group_id = g.id AND j.status IN ('draft', 'active')
                 ORDER BY j.id DESC LIMIT 1) AS journey_id
         FROM groups g
        WHERE g.kind = 'batch'
        ORDER BY g.id DESC`
    )
    .all() as Array<{ id: number; name: string; kind: string; members: number; journey_id: number | null }>;

  const forms = db
    .prepare(
      `SELECT f.id, f.name, f.token, f.status, f.group_id, COALESCE(g.name, '') AS group_name,
              (SELECT COUNT(*) FROM form_submissions s WHERE s.form_id = f.id) AS submissions,
              (SELECT j.id FROM journeys j
                 WHERE j.form_id = f.id AND j.status IN ('draft', 'active')
                 ORDER BY j.id DESC LIMIT 1) AS journey_id
         FROM forms f
    LEFT JOIN groups g ON g.id = f.group_id
        ORDER BY f.created_at DESC, f.id DESC`
    )
    .all() as Array<{
    id: number;
    name: string;
    token: string;
    status: string;
    group_id: number;
    group_name: string;
    submissions: number;
    journey_id: number | null;
  }>;

  return {
    groups: groups.map((row) => ({
      id: row.id,
      name: row.name,
      kind: row.kind,
      members: row.members,
      journeyId: row.journey_id ?? null
    })),
    forms: forms.map((row) => ({
      id: row.id,
      name: row.name,
      token: row.token,
      status: row.status,
      groupId: row.group_id,
      groupName: row.group_name,
      submissions: row.submissions,
      journeyId: row.journey_id ?? null
    }))
  };
}

/**
 * بتفتح المجموعة والاستمارة والمسار معاً.
 *
 * ⚠️ **بترانزكشن وحدة.** دفعة نصّها مفتوحة — مجموعة بلا استمارة، أو
 * مسار على مجموعة مش موجودة — أسوأ من ولا دفعة: الشاشة بتعرضها وحدا
 * بيضيف عليها منتسبات وما حدا بياخد استمارة.
 *
 * 🔑 **والمجموعة والاستمارة بينفع يكونوا موجودين.** الدفعة بالعادة
 * بتبلّش قبل المسار: الاستمارة بتنفتح ورابطها بينبعت وبتنعبّى، والمنتسبات
 * بينضافوا لمجموعة. لما ييجي وقت المسار، فتح مجموعة واستمارة جداد معناه
 * رابط تاني لنفس الدفعة واستمارة فاضية قبال وحدة فيها التسليمات — فهون
 * `groupId` و`formId` بيوصلوا الدفعة القايمة بالمسار بدل ما يعيدوا بناءها.
 */
export function openCleanPath(input: {
  startDate: string;
  /** مجموعة موجودة بدل مجموعة جديدة. */
  groupId?: number | string | null;
  /** استمارة موجودة بدل استمارة جديدة. */
  formId?: number | string | null;
  /**
   * بينفع تنحوّل استمارة من مجموعة لمجموعة.
   *
   * 🔒 نقل استمارة شغلة استمارات مش شغلة مسارات: بيغيّر وين بتنزل
   * التسليمات الجاية. فاللي عنده `journeys.manage` بيفتح دفعة، واللي
   * بدّه ينقل الاستمارة لازم `forms.manage` كمان — والمسار بيقرّر.
   */
  mayMoveForm?: boolean;
}): OpenCleanResult {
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

  const db = getDb();
  const newName = cleanPathName(startDate);
  const wantGroup = asId(input.groupId);
  const wantForm = asId(input.formId);

  let group: GroupRow | null = null;
  if (wantGroup) {
    group = (db.prepare("SELECT id, name, kind FROM groups WHERE id = ?").get(wantGroup) as GroupRow | undefined) ?? null;
    if (!group) {
      return { ok: false, error: "المجموعة اللي اخترتيها مش موجودة." };
    }
    // 🔴 `syncEnrollments` بتقبل `batch` وبس، وبترجع بصمت عن أي نوع تاني.
    if (group.kind !== "batch") {
      return {
        ok: false,
        error: `مجموعة «${group.name}» نوعها «${group.kind || "بلا نوع"}» مش دفعة — المسار ما بيسجّل منها ولا منتسبة. اختاري مجموعة دفعة أو افتحي جديدة.`
      };
    }
    const busy = journeyOnGroup(group.id);
    if (busy) {
      return {
        ok: false,
        error: `في مسار شغّال (#${busy}) على مجموعة «${group.name}» — مسارين على نفس المجموعة معناهن طقمين رسائل لنفس المنتسبات.`
      };
    }
  } else {
    // اسم المجموعة `UNIQUE` بالسكيما، فالتضارب بينكشف بأي حال — بس
    // كـ«قيد انكسر» بدل ما يقول شو تعملي.
    const clash = db.prepare("SELECT id FROM groups WHERE name = ?").get(newName) as { id: number } | undefined;
    if (clash) {
      return {
        ok: false,
        error: `في مجموعة اسمها «${newName}» خلص. إذا هاي نفس الدفعة اختاريها من «مجموعة موجودة»، وإذا لأ غيّري التاريخ.`
      };
    }
  }

  let form: FormRow | null = null;
  if (wantForm) {
    form = (db.prepare("SELECT id, name, group_id FROM forms WHERE id = ?").get(wantForm) as FormRow | undefined) ?? null;
    if (!form) {
      return { ok: false, error: "الاستمارة اللي اخترتيها مش موجودة." };
    }
    const busy = journeyOnForm(form.id);
    if (busy) {
      return { ok: false, error: `استمارة «${form.name}» مربوطة بمسار شغّال (#${busy}). اختاري غيرها أو افتحي جديدة.` };
    }
    // الاستمارة بتكتب تسليماتها على مجموعتها، فلازم تصير على مجموعة
    // الدفعة. منحوّلها إذا مجموعتها القديمة بلا مسار شغّال — وإلا كنا
    // منسحب استمارة من تحت دفعة شغّالة.
    if (!group || form.group_id !== group.id) {
      if (input.mayMoveForm === false) {
        const its = db.prepare("SELECT name FROM groups WHERE id = ?").get(form.group_id) as
          | { name: string }
          | undefined;
        return {
          ok: false,
          error: `استمارة «${form.name}» مربوطة بمجموعة «${its?.name ?? form.group_id}»، ونقلها بدّه صلاحية «الاستمارات». اختاري مجموعة «${its?.name ?? form.group_id}» نفسها، أو استمارة على مجموعة الدفعة.`
        };
      }
      const holder = journeyOnGroup(form.group_id);
      if (holder) {
        const its = db.prepare("SELECT name FROM groups WHERE id = ?").get(form.group_id) as
          | { name: string }
          | undefined;
        return {
          ok: false,
          error: `استمارة «${form.name}» مربوطة بمجموعة «${its?.name ?? form.group_id}» وعليها مسار شغّال (#${holder}) — ما منسحبها من تحتها. اختاري نفس المجموعة أو استمارة تانية.`
        };
      }
    }
  }

  const anchorDate = anchorForStart(startDate);

  db.exec("BEGIN");
  try {
    const groupId = group
      ? group.id
      : Number(db.prepare("INSERT INTO groups (name, kind) VALUES (?, 'batch')").run(newName).lastInsertRowid);

    let formId: number;
    let token: string;
    let movedForm = false;

    if (form) {
      if (form.group_id !== groupId) {
        db.prepare("UPDATE forms SET group_id = ? WHERE id = ?").run(groupId, form.id);
        movedForm = true;
      }
      const row = db.prepare("SELECT token FROM forms WHERE id = ?").get(form.id) as { token: string };
      formId = form.id;
      token = row.token;
    } else {
      // الاستمارة بتنعمل من تمبلت كلين — نفس الأسئلة اللي بتعبّيها الدفعة
      // اليوم، بلا ما حدا يعيد بناءهن.
      const created = createForm({ name: `${newName} — استمارة`, groupId, fromTemplate: true });
      formId = created.id;
      token = created.token;
    }

    const journeyId = Number(
      db
        .prepare("INSERT INTO journeys (template_id, group_id, anchor_date, kind, form_id) VALUES (?, ?, ?, 'clean', ?)")
        .run(templateId, groupId, anchorDate, formId).lastInsertRowid
    );

    db.exec("COMMIT");
    return {
      ok: true,
      journeyId,
      groupId,
      formId,
      token,
      // الاسم اللي بتعرفه الشاشة هو اسم المجموعة — مش اسم مؤلّف من
      // التاريخ — لأنّ `listOpenCleanPaths` بتقراه من `groups.name`.
      name: group ? group.name : newName,
      anchorDate,
      reusedGroup: Boolean(group),
      reusedForm: Boolean(form),
      movedForm
    };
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
