import {
  addMembersToGroup,
  createMember,
  getDb,
  getMember,
  listGroupMembers,
  localPhoneIsComplete,
  normalizeImportPhone,
  updateMemberProfile
} from "../db";
import { ensureSubmissionForMember } from "../forms/enroll-row";
import { cleanPathForm } from "./clean-path";
import { SEND_WINDOW_MS } from "./engine";
import { recordCatchUp } from "./catch-up";
import { stepDueAt } from "./schedule";
import { getJourney, listSteps, othersGot, oweStep, syncEnrollments } from "./store";

/**
 * ضمّ منتسبين لمسار شغّال — **وقرار واعي بكل اللي فاتهن.**
 *
 * الإضافة بحد ذاتها سطر بالقاعدة. اللي بدّه تفكير هو اللحظة اللي
 * بعدها: مسار ماشي من أسبوعين بعت ست رسائل ورابط استمارة، والجديدة ما
 * أخدت ولا وحدة. المنظومة لحالها بتعوّض (بتبعت الوحدة، وبتعرض لما
 * يكونوا أكتر) — بس اللي بيضيف بيعرف السياق اللي المنظومة ما بتعرفه:
 * هاي حوّلت من دفعة تانية وأخدت الرسائل، وهاي جديدة بالكامل.
 *
 * 🔑 **والرقم هو الهوية.** `members.phone` فريد بالقاعدة، والواتساب
 * بيوصل جهاز مش شخص — فـ«خليهن الاثنين على نفس الرقم» ما بينفع يكون
 * صفّين. بينفع يكون صفّ واحد والاسم التاني مكتوب جنبه، وهاد اللي
 * بيعمله `both`.
 */

export type JoinInput = { name: string; phone: string; city?: string };

/** شو منعمل بالصف لما يكون الرقم موجود عنا. */
export type Decision =
  /** استعملي الموجود زي ما هو (وضيفيه للمسار إذا مش عليه). */
  | "use"
  /** حدّثي اسمه ومدينته من الصف الجديد. */
  | "replace"
  /** خلّي القديم زي ما هو واكتبي الاسم الجديد جنبه بالملاحظات. */
  | "both"
  /** تجاهلي الصف كلّه. */
  | "skip";

export type RowPlan = {
  index: number;
  raw: string;
  name: string;
  city: string;
  /** الرقم بعد التعقيم. فاضي = ما انقرا. */
  phone: string;
  /** سبب إنّ الصف ما بينضاف أبداً. */
  problem: string | null;
  existing: {
    memberId: number;
    name: string;
    city: string;
    /** موجود على هالمسار نفسه = التكرار اللي بدّه قرار. */
    onPath: boolean;
    state: string | null;
  } | null;
};

export type PathAction = {
  key: string;
  kind: "step" | "form";
  stepId: number | null;
  label: string;
  note: string;
};

export function planRows(journeyId: number, rows: JoinInput[]): RowPlan[] {
  const journey = getJourney(journeyId);
  const onPath = new Map<number, string>();
  if (journey) {
    for (const row of getDb()
      .prepare("SELECT member_id, state FROM journey_enrollments WHERE journey_id = ?")
      .all(journeyId) as Array<{ member_id: number; state: string }>) {
      onPath.set(row.member_id, row.state);
    }
  }

  const seen = new Map<string, number>();

  return rows.map((row, index) => {
    const raw = (row.phone ?? "").trim();
    const name = (row.name ?? "").trim();
    const city = (row.city ?? "").trim();
    /*
     * 🔴 **`normalizeImportPhone` بترمي** على أشكال زي «08482963» —
     * ومعاينة الضمّ كانت بتوقع كلها بـ500 بسبب سطر واحد. سطر ما انقرا
     * = مشكلة بالسطر، مش انهيار بالطلب.
     */
    let phone = "";
    try {
      phone = raw ? normalizeImportPhone(raw) : "";
    } catch {
      phone = "";
    }

    const plan: RowPlan = { index, raw, name, city, phone, problem: null, existing: null };

    if (!raw) {
      plan.problem = "بلا رقم.";
      return plan;
    }
    if (!phone || phone.replace(/\D/g, "").length < 8) {
      plan.problem = "الرقم ما انقرا.";
      return plan;
    }
    // 🔴 الناقص بيصير `+972…` كامل الشكل وميت — بينمسك هون، بالباب،
    // وهي لسّه قاعدة قدّام الشاشة وبتقدر تصلّحه.
    if (!localPhoneIsComplete(phone)) {
      const digits = phone.replace(/\D/g, "");
      plan.problem = `الرقم ناقص — ${digits.length - 3} خانات بعد ${digits.slice(0, 3)} بدل تسعة. صلّحيه قبل الضمّ.`;
      return plan;
    }

    // 🔑 **التكرار جوّا نفس القائمة بينمسك هون مش بالقاعدة.** لصق 40 صف
    // فيهن نفس الرقم مرتين بيمرق سطرين بنفس الهوية، والتاني بيكتب فوق
    // الأول بصمت.
    const before = seen.get(phone);
    if (before !== undefined) {
      plan.problem = `مكرر بالقائمة — نفس رقم السطر ${before + 1}.`;
      return plan;
    }
    seen.set(phone, index);

    const member = getDb().prepare("SELECT id, name, city FROM members WHERE phone = ?").get(phone) as
      | { id: number; name: string; city: string }
      | undefined;

    if (member) {
      plan.existing = {
        memberId: member.id,
        name: member.name,
        city: member.city,
        onPath: onPath.has(member.id),
        state: onPath.get(member.id) ?? null
      };
    }

    return plan;
  });
}

const WEEKDAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

/**
 * شو عملـه المسار خلص، واللي الجديدة فاتها.
 *
 * 🔑 **الخطوة اللي ما وصلت حدا مش «فايتة».** مسار انفتح متأخّر فات
 * ساعته على الكل — ولا وحدة مستحقّاها، وبعثها هلق هي رسالة نص الليل
 * اللي النافذة موجودة عشانها.
 */
export function pathActions(journeyId: number, now = new Date()): PathAction[] {
  const journey = getJourney(journeyId);
  if (!journey) {
    return [];
  }

  const actions: PathAction[] = [];

  for (const step of listSteps(journey.templateId)) {
    const dueAt = stepDueAt(journey.anchorDate, step);
    if (now.getTime() < dueAt.getTime() + SEND_WINDOW_MS) {
      continue;
    }
    if (!othersGot(journeyId, step.id)) {
      continue;
    }
    actions.push({
      key: `step:${step.id}`,
      kind: "step",
      stepId: step.id,
      label: step.label.trim() || step.templateName || `خطوة ${step.id}`,
      note: `أسبوع ${step.week} · ${WEEKDAYS[step.weekday] ?? ""} ${step.sendTime}`
    });
  }

  // النوع والاستمارة مش على نوع `Journey` المشترك — بينجابوا من الصف.
  const clean = getDb().prepare("SELECT kind, form_id AS formId FROM journeys WHERE id = ?").get(journeyId) as
    | { kind: string; formId: number | null }
    | undefined;

  if (clean?.kind === "clean" && clean.formId) {
    actions.push({
      key: "form",
      kind: "form",
      stepId: null,
      label: "رابط الاستمارة",
      note: "بينبعت لحاله لكل منتسبة جديدة ما عبّت الاستمارة."
    });
  }

  return actions;
}

export type JoinRequest = {
  rows: Array<JoinInput & { decision?: Decision }>;
  /** معرّفات الخطوات اللي بدها تنبعت للجداد. */
  steps: number[];
  /** يوصلهم رابط الاستمارة؟ */
  formLink: boolean;
};

export type JoinResult = {
  added: number;
  updated: number;
  skipped: number;
  /** الصفوف اللي ما انضافت وليش. */
  problems: Array<{ name: string; phone: string; error: string }>;
  /** كم رسالة تعويض انحجزت، وبأي ترتيب بتنفكّ. */
  queued: number;
  /**
   * كم صفّ جديد انفتح بتقرير الاستمارات.
   *
   * 🔑 الضمّ على المسار بيفتح الصف لحاله (قرار وسام 17.12) — واللي
   * سجّل بالاستمارة من قبل ما بينعدّ هون لأن صفّه موجود.
   */
  registered: number;
};

function noteBoth(memberId: number, name: string) {
  const member = getMember(memberId);
  if (!member || !name || member.name === name) {
    return;
  }
  const line = `اسم تاني على نفس الرقم: ${name}`;
  if (member.notes.includes(line)) {
    return;
  }
  updateMemberProfile(memberId, { notes: `${member.notes}\n${line}`.trim() });
}

/**
 * بتضيف الصفوف وبتطبّق عليهم اللي انختار.
 *
 * ⚠️ **التعويض بينفكّ واحد ورا التاني مش دفعة.** ست رسائل بنفس الثانية
 * على رقم واحد بتقرا سبام عند ميتا وعند المنتسبة — فبتنحجز الأولى
 * وبينكتب «accepted»، و`releaseNextCatchUp` بتفكّ الباقي كل دقيقة،
 * محصورة باللي انختار عبر `journey_catchup_picks`.
 */
export function joinMembers(journeyId: number, request: JoinRequest, now = new Date()): JoinResult {
  const journey = getJourney(journeyId);
  const result: JoinResult = { added: 0, updated: 0, skipped: 0, problems: [], queued: 0, registered: 0 };
  if (!journey) {
    result.problems.push({ name: "", phone: "", error: "المسار مش موجود." });
    return result;
  }

  const plans = planRows(
    journeyId,
    request.rows.map((row) => ({ name: row.name, phone: row.phone, city: row.city }))
  );

  const before = new Set(
    (
      getDb().prepare("SELECT id FROM journey_enrollments WHERE journey_id = ?").all(journeyId) as Array<{
        id: number;
      }>
    ).map((row) => row.id)
  );

  const wanted: number[] = [];

  for (const plan of plans) {
    const decision: Decision = request.rows[plan.index]?.decision ?? (plan.existing ? "use" : "use");

    if (plan.problem) {
      result.problems.push({ name: plan.name, phone: plan.raw, error: plan.problem });
      continue;
    }

    if (decision === "skip") {
      result.skipped += 1;
      continue;
    }

    if (!plan.existing) {
      try {
        const member = createMember({ name: plan.name, phone: plan.phone, city: plan.city });
        if (member) {
          wanted.push(member.id);
          result.added += 1;
        }
      } catch (error) {
        result.problems.push({
          name: plan.name,
          phone: plan.raw,
          error: error instanceof Error ? error.message : "ما انضاف."
        });
      }
      continue;
    }

    if (decision === "replace") {
      updateMemberProfile(plan.existing.memberId, {
        name: plan.name || plan.existing.name,
        city: plan.city || plan.existing.city
      });
      result.updated += 1;
    } else if (decision === "both") {
      noteBoth(plan.existing.memberId, plan.name);
      result.updated += 1;
    }

    if (plan.existing.onPath) {
      // موجودة على المسار خلص — القرار كان عن بياناتها، مش عن ضمّها.
      continue;
    }
    wanted.push(plan.existing.memberId);
    result.added += 1;
  }

  if (wanted.length) {
    const already = new Set(listGroupMembers(journey.groupId).map((member) => member.id));
    const toAdd = wanted.filter((id) => !already.has(id));
    if (toAdd.length) {
      addMembersToGroup(journey.groupId, toAdd);
    }
    syncEnrollments(journeyId, now);

    /*
     * 🔑 **الضمّ على المسار = صفّ بتقرير الاستمارات** (وسام 17.12).
     * التقرير صار أساس المعلومات لكل مين على المسار مش «مين سجّل»،
     * واللي بينضاف بالإيد كان بيوجد بالمسار ومفقود عن الورقة.
     *
     * هون مش بالراوت: الضمّ بالجملة وضمّ مجموعة بيمرقوا من نفس الدالة،
     * ولو كتبناها بالراوت كان بس ضمّ الواحد بياخد صف.
     */
    for (const memberId of wanted) {
      const member = getMember(memberId);
      if (!member) {
        continue;
      }
      const row = ensureSubmissionForMember({
        memberId,
        groupId: journey.groupId,
        formId: cleanPathForm(journeyId),
        name: member.name,
        phone: member.phone,
        city: member.city
      });
      if (row?.created) {
        result.registered += 1;
      }
    }
  }

  const fresh = (
    getDb().prepare("SELECT id FROM journey_enrollments WHERE journey_id = ?").all(journeyId) as Array<{
      id: number;
    }>
  )
    .map((row) => row.id)
    .filter((id) => !before.has(id));

  const db = getDb();
  const picked = new Set(request.steps);
  const all = pathActions(journeyId, now);
  // 🔴 **ما بنكتب قرار عن إشي ما انعرض.** الشاشة بتبعت `formLink:false`
  // كمان لما ما يكون في رابط أصلاً (مسار مش كلين) — ولو كتبنا الشطب
  // على هالأساس، كان أي مسار ينتحوّل لكلين بعدين بيلاقي منتسبيه
  // مشطوبين بقرار ما حدا أخده.
  const formOffered = all.some((action) => action.kind === "form");
  const offered = all
    .filter((action) => action.kind === "step" && action.stepId !== null)
    .map((action) => action.stepId as number);
  const order = offered.filter((stepId) => picked.has(stepId));

  for (const enrollmentId of fresh) {
    // كل خطوة انعرضت بينكتب عنها صفّ — المعلّمة والمشلوحة — عشان
    // «قرّرنا ولا وحدة» تنفرق عن «ما قرّرنا بعد».
    for (const stepId of offered) {
      db.prepare(
        "INSERT OR IGNORE INTO journey_catchup_picks (enrollment_id, step_id, picked) VALUES (?, ?, ?)"
      ).run(enrollmentId, stepId, picked.has(stepId) ? 1 : 0);
    }

    if (order.length) {
      oweStep(enrollmentId, order[0]);
      // «accepted» هي اللي بتخلي `releaseNextCatchUp` تفكّ الباقي
      // واحد كل دقيقة. بلاها بتنبعت كلها بنفس التيك.
      recordCatchUp(enrollmentId, order.length > 1 ? "accepted" : "done", now);
      result.queued += order.length;
    } else {
      // قرار صريح: ما في تعويض. «done» بتمنع العرض الأوتوماتيكي كمان —
      // وإلا بتوصلها رسالة «بدك اللي فاتك؟» بعد ما حدا قرّر إنها لأ.
      recordCatchUp(enrollmentId, "done", now);
    }

    if (formOffered && !request.formLink) {
      db.prepare("INSERT OR IGNORE INTO journey_form_skips (enrollment_id) VALUES (?)").run(enrollmentId);
    }
  }

  return result;
}
