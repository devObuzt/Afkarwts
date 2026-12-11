import test from "node:test";
import assert from "node:assert/strict";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

/**
 * ضمّ منتسبين لمسار ماشي: التكرار، والقرار على اللي فات.
 */

type Seeded = { journeyId: number; groupId: number; stepIds: number[] };

/** الملف كلّه على قاعدة وحدة — فرقم «القديمة» لازم يختلف كل مسار. */
let seeds = 0;

/** مسار بأربع خطوات، تلاتة منهن وصلوا الدفعة خلص. */
async function seed(name: string): Promise<Seeded & { oldPhone: string }> {
  const { createGroup, createMember, addMembersToGroup, getDb } = await import("@/app/lib/db");
  const { createTemplate, createStep, createJourney, syncEnrollments } = await import("@/app/lib/journeys/store");

  seeds += 1;
  const oldPhone = `+97250000${String(1000 + seeds)}`;
  const group = createGroup(name);
  const old = createMember({ name: "منتسبة قديمة", phone: oldPhone });
  addMembersToGroup(group.id, [old!.id]);

  const template = createTemplate({ name: `${name} — الخطوات` });
  const stepIds = [1, 2, 3, 4].map(
    (day) =>
      createStep({
        templateId: template.id,
        week: 1,
        weekday: day,
        sendTime: "09:00",
        templateName: `t${day}`,
        templateLanguage: "ar",
        bodyParams: [],
        templatePreview: `رسالة ${day}`,
        label: `خطوة ${day}`
      }).id
  );

  // مرساة بعيدة بالماضي: كل الخطوات فاتت ساعتها ونافذتها.
  const journey = createJourney({ templateId: template.id, groupId: group.id, anchorDate: "2026-01-04" });
  syncEnrollments(journey.id, new Date("2026-01-20T10:00:00.000Z"));

  const enrollment = getDb()
    .prepare("SELECT id FROM journey_enrollments WHERE journey_id = ?")
    .get(journey.id) as { id: number };

  // التلاتة الأوائل وصلوا القديمة فعلاً — والرابعة لأ.
  for (const stepId of stepIds.slice(0, 3)) {
    getDb()
      .prepare(
        `INSERT INTO journey_sends (enrollment_id, step_id, state, attempted_at)
              VALUES (?, ?, 'sent', '2026-01-05 09:00:00')
         ON CONFLICT (enrollment_id, step_id) DO UPDATE SET state = 'sent'`
      )
      .run(enrollment.id, stepId);
  }

  return { journeyId: journey.id, groupId: group.id, stepIds, oldPhone };
}

test("🔑 اللي عملـه المسار بينعرض — والخطوة اللي ما وصلت حدا مش منها", async () => {
  const { pathActions } = await import("@/app/lib/journeys/join");
  const { journeyId, stepIds } = await seed("دفعة الإجراءات");

  const actions = pathActions(journeyId, new Date("2026-01-20T10:00:00.000Z"));
  const steps = actions.filter((action) => action.kind === "step").map((action) => action.stepId);

  assert.deepEqual(steps, stepIds.slice(0, 3), "التلاتة اللي وصلوا الدفعة");
  assert.ok(!steps.includes(stepIds[3]), "🔴 خطوة ما وصلت ولا وحدة مش «فايتة» — بعثها هلق رسالة نص الليل");
});

test("الرقم الموجود على المسار بينعرض كتكرار، والجديد بينعرض جديد", async () => {
  const { createMember } = await import("@/app/lib/db");
  const { planRows } = await import("@/app/lib/journeys/join");
  const { journeyId, oldPhone } = await seed("دفعة التكرار");

  // موجودة بالمنظومة بس مش على المسار.
  createMember({ name: "برّا المسار", phone: "+972500000077" });

  const rows = planRows(journeyId, [
    { name: "وحدة جديدة", phone: "0509999999" },
    { name: "نفس الرقم", phone: oldPhone },
    { name: "برّا", phone: "0500000077" }
  ]);

  assert.equal(rows[0].existing, null, "جديدة");
  assert.equal(rows[1].existing?.onPath, true, "على المسار خلص");
  assert.equal(rows[2].existing?.onPath, false, "موجودة بس مش على المسار");
});

test("🔑 التكرار جوّا نفس اللصق بينمسك قبل القاعدة", async () => {
  const { planRows } = await import("@/app/lib/journeys/join");
  const { journeyId } = await seed("دفعة اللصق");

  const rows = planRows(journeyId, [
    { name: "الأولى", phone: "052-699-3229" },
    { name: "التانية", phone: "0526993229" },
    { name: "بلا رقم", phone: "" }
  ]);

  assert.equal(rows[0].problem, null);
  assert.match(rows[1].problem ?? "", /مكرر/, "نفس الرقم بصيغة تانية");
  assert.match(rows[2].problem ?? "", /بلا رقم/);
});

test("علّمت خطوتين من تلاتة: التالتة بتضل مكتوب عنها skipped وما بتنبعت", async () => {
  const { getDb } = await import("@/app/lib/db");
  const { joinMembers } = await import("@/app/lib/journeys/join");
  const { owedBacklog } = await import("@/app/lib/journeys/store");
  const { journeyId, stepIds } = await seed("دفعة الاختيار");
  const now = new Date("2026-01-20T10:00:00.000Z");

  const result = joinMembers(
    journeyId,
    { rows: [{ name: "متأخّرة", phone: "0591111111" }], steps: [stepIds[0], stepIds[1]], formLink: true },
    now
  );
  assert.equal(result.added, 1);

  const enrollment = getDb()
    .prepare(
      `SELECT e.id FROM journey_enrollments e JOIN members m ON m.id = e.member_id
        WHERE e.journey_id = ? AND m.phone = ?`
    )
    .get(journeyId, "+970591111111") as { id: number };

  const owed = owedBacklog(enrollment.id, new Date("2026-01-20T11:00:00.000Z")).map((row) => row.stepId);
  assert.ok(!owed.includes(stepIds[2]), "🔴 اللي ما انعلّم ما بيرجع من ورا الظهر بعد دقيقة");
  assert.ok(owed.every((stepId) => stepId === stepIds[0] || stepId === stepIds[1]), "بس اللي انعلّم");
});

test("🔑 ولا إشي معلّم = ولا رسالة، ولا حتى العرض الأوتوماتيكي", async () => {
  const { getDb } = await import("@/app/lib/db");
  const { joinMembers } = await import("@/app/lib/journeys/join");
  const { catchUpState } = await import("@/app/lib/journeys/catch-up");
  const { owedBacklog } = await import("@/app/lib/journeys/store");
  const { journeyId } = await seed("دفعة بلا تعويض");
  const now = new Date("2026-01-20T10:00:00.000Z");

  joinMembers(journeyId, { rows: [{ name: "بلا تعويض", phone: "0592222222" }], steps: [], formLink: true }, now);

  const enrollment = getDb()
    .prepare(
      `SELECT e.id FROM journey_enrollments e JOIN members m ON m.id = e.member_id
        WHERE e.journey_id = ? AND m.phone = ?`
    )
    .get(journeyId, "+970592222222") as { id: number };

  assert.equal(catchUpState(enrollment.id), "done", "العرض ما بينبعت بعد ما حدا قرّر لأ");
  assert.deepEqual(owedBacklog(enrollment.id, now), [], "ولا خطوة مستحقّة");
});

test("التعويض بينفكّ وحدة وحدة — مش التلاتة بنفس التيك", async () => {
  const { getDb } = await import("@/app/lib/db");
  const { joinMembers } = await import("@/app/lib/journeys/join");
  const { catchUpState } = await import("@/app/lib/journeys/catch-up");
  const { journeyId, stepIds } = await seed("دفعة الوتيرة");
  const now = new Date("2026-01-20T10:00:00.000Z");

  joinMembers(journeyId, { rows: [{ name: "تلاتة", phone: "0593333333" }], steps: stepIds.slice(0, 3), formLink: true }, now);

  const enrollment = getDb()
    .prepare(
      `SELECT e.id FROM journey_enrollments e JOIN members m ON m.id = e.member_id
        WHERE e.journey_id = ? AND m.phone = ?`
    )
    .get(journeyId, "+970593333333") as { id: number };

  const owedNow = getDb()
    .prepare("SELECT step_id FROM journey_owed WHERE enrollment_id = ?")
    .all(enrollment.id) as Array<{ step_id: number }>;
  assert.equal(owedNow.length, 1, "🔴 وحدة بس — تلاتة بنفس الثانية بتقرا سبام عند ميتا");
  assert.equal(owedNow[0].step_id, stepIds[0], "الأقدم أولاً");
  assert.equal(catchUpState(enrollment.id), "accepted", "والباقي بيفكّه المفكّك كل دقيقة");
});

test("«الجديد محلّه» بيحدّث الاسم، و«خلّي القديم» ما بيلمسه", async () => {
  const { findMemberByPhone } = await import("@/app/lib/db");
  const { joinMembers } = await import("@/app/lib/journeys/join");
  const { journeyId, oldPhone } = await seed("دفعة القرار");
  const now = new Date("2026-01-20T10:00:00.000Z");

  joinMembers(
    journeyId,
    { rows: [{ name: "اسم جديد", phone: oldPhone, decision: "use" }], steps: [], formLink: true },
    now
  );
  assert.equal(findMemberByPhone(oldPhone)?.name, "منتسبة قديمة", "«خلّي القديم» ما بيلمس البيانات");

  joinMembers(
    journeyId,
    { rows: [{ name: "اسم جديد", phone: oldPhone, decision: "replace" }], steps: [], formLink: true },
    now
  );
  assert.equal(findMemberByPhone(oldPhone)?.name, "اسم جديد");
});

test("🔑 «الاثنين» ما بتعمل صفّين — الرقم هو الهوية، فالاسم التاني بينكتب جنبه", async () => {
  const { findMemberByPhone, getDb } = await import("@/app/lib/db");
  const { joinMembers } = await import("@/app/lib/journeys/join");
  const { journeyId, oldPhone } = await seed("دفعة الاثنين");

  joinMembers(
    journeyId,
    { rows: [{ name: "البنت", phone: oldPhone, decision: "both" }], steps: [], formLink: true },
    new Date("2026-01-20T10:00:00.000Z")
  );

  const member = findMemberByPhone(oldPhone);
  assert.equal(member?.name, "منتسبة قديمة", "القديم ضلّ هو");
  assert.match(member?.notes ?? "", /البنت/, "والاسم التاني محفوظ");

  const count = getDb().prepare("SELECT COUNT(*) AS n FROM members WHERE phone = ?").get(oldPhone) as {
    n: number;
  };
  assert.equal(count.n, 1, "🔴 صفّين على نفس الرقم مستحيل — والواتساب بيوصل جهاز مش شخص");
});

test("شيل رابط الاستمارة = ما بتستحقّه، وما بينبعتلها", async () => {
  const { getDb } = await import("@/app/lib/db");
  const { createForm } = await import("@/app/lib/forms/store");
  const { joinMembers } = await import("@/app/lib/journeys/join");
  const { owedFormLinks } = await import("@/app/lib/journeys/form-link");
  const { journeyId, groupId } = await seed("دفعة الاستمارة");
  const now = new Date("2026-01-20T10:00:00.000Z");

  const form = createForm({ name: "استمارة", groupId });
  getDb().prepare("UPDATE journeys SET kind = 'clean', form_id = ? WHERE id = ?").run(form.id, journeyId);

  joinMembers(journeyId, { rows: [{ name: "بلا رابط", phone: "0594444444" }], steps: [], formLink: false }, now);
  joinMembers(journeyId, { rows: [{ name: "مع رابط", phone: "0595555555" }], steps: [], formLink: true }, now);

  const owed = owedFormLinks(journeyId).map((item) => item.memberId);
  const withLink = getDb().prepare("SELECT id FROM members WHERE phone = ?").get("+970595555555") as { id: number };
  const without = getDb().prepare("SELECT id FROM members WHERE phone = ?").get("+970594444444") as { id: number };

  assert.ok(owed.includes(withLink.id), "اللي انعلّمت بتاخده");
  assert.ok(!owed.includes(without.id), "واللي انشال عنها لأ");
});

test("🔴 مسار بلا استمارة ما بينكتب عليه قرار شطب — الشاشة بتبعت false وهي ما عرضت إشي", async () => {
  const { getDb } = await import("@/app/lib/db");
  const { joinMembers } = await import("@/app/lib/journeys/join");
  const { journeyId } = await seed("دفعة بلا استمارة");

  joinMembers(
    journeyId,
    { rows: [{ name: "بلا استمارة", phone: "0596666666" }], steps: [], formLink: false },
    new Date("2026-01-20T10:00:00.000Z")
  );

  const enrollment = getDb()
    .prepare(
      `SELECT e.id FROM journey_enrollments e JOIN members m ON m.id = e.member_id
        WHERE e.journey_id = ? AND m.phone = ?`
    )
    .get(journeyId, "+970596666666") as { id: number };

  const skips = getDb()
    .prepare("SELECT COUNT(*) AS n FROM journey_form_skips WHERE enrollment_id = ?")
    .get(enrollment.id) as { n: number };
  assert.equal(skips.n, 0, "لو انكتب، أي تحويل للمسار لكلين بعدين بيلاقيهم مشطوبين بقرار ما حدا أخده");
});
