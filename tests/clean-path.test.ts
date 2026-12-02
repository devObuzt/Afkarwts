import test from "node:test";
import assert from "node:assert/strict";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

test("🔑 المرساة هي الأحد اللي قبل البداية — مش يوم البداية", async () => {
  const { anchorForStart, startFromAnchor } = await import("@/app/lib/journeys/clean-path");
  // دفعة 15.11 الحقيقية: وسام حطّ مرساتها 12.11 بالإيد.
  assert.equal(anchorForStart("2026-11-15"), "2026-11-08");
  // ورجوعاً: أي يوم بالأسبوع السابق بيرجّع نفس يوم البداية.
  assert.equal(startFromAnchor("2026-11-08"), "2026-11-15");
  assert.equal(startFromAnchor("2026-11-12"), "2026-11-15");
});

test("🔴 أول رسالة بتطلع الأربعاء اللي قبل الأحد — مش أربعاء وسط الكلين", async () => {
  const { anchorForStart } = await import("@/app/lib/journeys/clean-path");
  const { stepDueAt } = await import("@/app/lib/journeys/schedule");

  const start = "2026-12-13";
  const anchor = anchorForStart(start);
  // خطوة تمبلت كلين الأولى: أسبوع 1 · أربعاء · 14:00.
  const first = stepDueAt(anchor, { week: 1, weekday: 3, sendTime: "14:00" });
  assert.equal(first.toISOString().slice(0, 10), "2026-12-09", "الأربعاء اللي قبل الأحد");

  // وأسبوع الكلين هو أسبوع 2: أحده هو يوم البداية بالضبط.
  const day1 = stepDueAt(anchor, { week: 2, weekday: 0, sendTime: "09:00" });
  assert.equal(day1.toISOString().slice(0, 10), start);

  // ولو انحطّت المرساة على يوم البداية — الغلط اللي الزر موجود يمنعه —
  // أول رسالة بتطلع أربعاء **جوّا** الكلين.
  const wrong = stepDueAt(start, { week: 1, weekday: 3, sendTime: "14:00" });
  assert.equal(wrong.toISOString().slice(0, 10), "2026-12-16");
});

test("البداية لازم أحد", async () => {
  const { isStartDate } = await import("@/app/lib/journeys/clean-path");
  assert.equal(isStartDate("2026-12-13"), true, "13.12.2026 أحد");
  assert.equal(isStartDate("2026-12-20"), true);
  // التاريخ اللي حكى عنه وسام كمثال — وهو ثلاثاء.
  assert.equal(isStartDate("2026-12-15"), false);
  assert.equal(isStartDate("شو هاد"), false);
  assert.equal(isStartDate(""), false);
});

test("الاسم زي ما وسام بيسمّيهن", async () => {
  const { cleanPathName } = await import("@/app/lib/journeys/clean-path");
  assert.equal(cleanPathName("2026-12-13"), "كلين 13.12");
  assert.equal(cleanPathName("2026-11-15"), "كلين 15.11");
});

/**
 * تمبلت كلين جاهز للاختبار.
 *
 * ⚠️ الاختبارات بالملف بتتشارك قاعدة وحدة، فكل واحد بيجهّز اللي بدّه
 * بدل ما يتّكل على اللي قبله — وإلا ترتيب التشغيل بيصير جزء من الاختبار.
 */
async function withCleanTemplate() {
  const { createTemplate, createStep } = await import("@/app/lib/journeys/store");
  const { setCleanTemplate } = await import("@/app/lib/journeys/clean-path");
  const template = createTemplate({ name: `مسار كلين ${Math.random().toString(36).slice(2, 8)}` });
  createStep({
    templateId: template.id,
    week: 1,
    weekday: 3,
    sendTime: "14:00",
    templateName: "clean_start_announcement_v2",
    templateLanguage: "ar",
    bodyParams: ["13.12"],
    templatePreview: "أسبوع كلين بيبلش الأحد {{1}}"
  });
  setCleanTemplate(template.id);
  return template.id;
}

test("فتح دفعة بيعمل المجموعة والاستمارة والمسار معاً", async () => {
  const { openCleanPath, listOpenCleanPaths } = await import("@/app/lib/journeys/clean-path");
  const { getForm, listFields } = await import("@/app/lib/forms/store");
  const { getDb } = await import("@/app/lib/db");

  await withCleanTemplate();

  const result = openCleanPath({ startDate: "2026-12-13" });
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) {
    return;
  }

  assert.equal(result.name, "كلين 13.12");
  assert.equal(result.anchorDate, "2026-12-06");

  // المجموعة `batch` — وبلاها `syncEnrollments` بترفض تسجّل ولا منتسبة.
  const group = getDb().prepare("SELECT name, kind FROM groups WHERE id = ?").get(result.groupId) as {
    name: string;
    kind: string;
  };
  assert.equal(group.name, "كلين 13.12");
  assert.equal(group.kind, "batch");

  // الاستمارة مربوطة بالمجموعة وفيها أسئلة كلين.
  const form = getForm(result.formId)!;
  assert.equal(form.groupId, result.groupId);
  assert.ok(listFields(result.formId).length > 5, "استمارة كلين فيها أسئلتها");

  // والمسار معلّم كـ«كلين» ومربوط باستمارته.
  const journey = getDb()
    .prepare("SELECT kind, form_id, anchor_date FROM journeys WHERE id = ?")
    .get(result.journeyId) as { kind: string; form_id: number; anchor_date: string };
  assert.equal(journey.kind, "clean");
  assert.equal(journey.form_id, result.formId);
  assert.equal(journey.anchor_date, "2026-12-06");

  // وبتبيّن باللائحة بيوم بدايتها مش بمرساتها.
  const open = listOpenCleanPaths().filter((path) => path.journeyId === result.journeyId);
  assert.equal(open.length, 1);
  assert.equal(open[0].startDate, "2026-12-13");
  assert.equal(open[0].name, "كلين 13.12");
});

test("🔴 دفعتين بنفس التاريخ بترفض — بدل ما تنكسر على قيد", async () => {
  const { openCleanPath } = await import("@/app/lib/journeys/clean-path");
  await withCleanTemplate();

  const first = openCleanPath({ startDate: "2027-01-10" });
  assert.ok(first.ok, first.ok ? "" : first.error);

  const again = openCleanPath({ startDate: "2027-01-10" });
  assert.equal(again.ok, false);
  if (!again.ok) {
    assert.match(again.error, /كلين 10\.1/);
  }
});

test("بلا تمبلت محدّد ما بتنفتح دفعة", async () => {
  const { openCleanPath } = await import("@/app/lib/journeys/clean-path");
  const { getDb } = await import("@/app/lib/db");
  getDb().prepare("UPDATE journey_templates SET role = '' WHERE role = 'clean'").run();

  const result = openCleanPath({ startDate: "2027-02-07" });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.error, /تمبلت/);
  }
});

test("🔑 دفعة على مجموعة واستمارة موجودين — ولا رابط تاني ولا مجموعة فاضية", async () => {
  const { openCleanPath, listOpenCleanPaths } = await import("@/app/lib/journeys/clean-path");
  const { createForm, listSubmissions } = await import("@/app/lib/forms/store");
  const { getDb, createMember } = await import("@/app/lib/db");

  await withCleanTemplate();

  // الدفعة القايمة: مجموعة فيها منتسبة، واستمارة رابطها انبعت.
  const groupId = Number(
    getDb().prepare("INSERT INTO groups (name, kind) VALUES ('Clean 11.4', 'batch')").run().lastInsertRowid
  );
  const member = createMember({ name: "ريم", phone: "+972500000401" });
  getDb().prepare("INSERT INTO member_groups (member_id, group_id) VALUES (?, ?)").run(member.id, groupId);
  const existing = createForm({ name: "Clean 11.4", groupId, fromTemplate: true });

  const result = openCleanPath({ startDate: "2027-04-11", groupId, formId: existing.id });
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) {
    return;
  }

  assert.equal(result.groupId, groupId, "نفس المجموعة — ما انفتحت جديدة");
  assert.equal(result.formId, existing.id, "نفس الاستمارة");
  assert.equal(result.token, existing.token, "🔑 ونفس الرابط اللي انبعت");
  assert.equal(result.reusedGroup, true);
  assert.equal(result.reusedForm, true);
  assert.equal(result.movedForm, false);
  // الاسم من المجموعة مش من التاريخ — هاد اللي بتعرضه الشاشة.
  assert.equal(result.name, "Clean 11.4");

  // ولا مجموعة تانية باسم التاريخ.
  const stray = getDb().prepare("SELECT id FROM groups WHERE name = 'كلين 11.4'").get();
  assert.equal(stray, undefined, "ما انفتحت مجموعة تانية بالاسم المؤلّف");

  const open = listOpenCleanPaths().filter((path) => path.journeyId === result.journeyId);
  assert.equal(open.length, 1);
  assert.equal(open[0].members, 1, "المنتسبة اللي كانت بالمجموعة بتضل محسوبة");
  assert.equal(open[0].formToken, existing.token);
  assert.equal(listSubmissions({ formId: existing.id }).length, 0);
});

test("🔴 مجموعة عليها مسار شغّال بترفض — مسارين = طقمين رسائل", async () => {
  const { openCleanPath } = await import("@/app/lib/journeys/clean-path");
  await withCleanTemplate();

  const first = openCleanPath({ startDate: "2027-05-09" });
  assert.ok(first.ok, first.ok ? "" : first.error);
  if (!first.ok) {
    return;
  }

  const again = openCleanPath({ startDate: "2027-05-16", groupId: first.groupId });
  assert.equal(again.ok, false);
  if (!again.ok) {
    assert.match(again.error, /مسار شغّال/);
  }

  // ونفس الإشي للاستمارة.
  const sameForm = openCleanPath({ startDate: "2027-05-16", formId: first.formId });
  assert.equal(sameForm.ok, false);
  if (!sameForm.ok) {
    assert.match(sameForm.error, /مربوطة بمسار شغّال/);
  }
});

test("🔴 مجموعة مش «دفعة» بترفض — `syncEnrollments` بتهملها بصمت", async () => {
  const { openCleanPath } = await import("@/app/lib/journeys/clean-path");
  const { getDb } = await import("@/app/lib/db");
  await withCleanTemplate();

  const pathGroup = Number(
    getDb().prepare("INSERT INTO groups (name, kind) VALUES ('CLEAN كمسار', 'path')").run().lastInsertRowid
  );

  const result = openCleanPath({ startDate: "2027-06-13", groupId: pathGroup });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.error, /مش دفعة/);
  }
});

test("استمارة من مجموعة تانية بتنحوّل لمجموعة الدفعة — طالما مجموعتها بلا مسار", async () => {
  const { openCleanPath } = await import("@/app/lib/journeys/clean-path");
  const { createForm, getForm } = await import("@/app/lib/forms/store");
  const { getDb } = await import("@/app/lib/db");
  await withCleanTemplate();

  const idle = Number(
    getDb().prepare("INSERT INTO groups (name, kind) VALUES ('مجموعة الاستمارة', 'batch')").run().lastInsertRowid
  );
  const form = createForm({ name: "استمارة بلا دفعة", groupId: idle, fromTemplate: true });

  const result = openCleanPath({ startDate: "2027-07-11", formId: form.id });
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) {
    return;
  }

  assert.equal(result.movedForm, true);
  assert.equal(getForm(form.id)!.groupId, result.groupId, "الاستمارة صارت تكتب على مجموعة الدفعة");
});

test("اللي ينتخب: مجموعات الدفعات وبس، ومعها مين ماخدها", async () => {
  const { openCleanPath, listCleanOptions } = await import("@/app/lib/journeys/clean-path");
  const { getDb } = await import("@/app/lib/db");
  await withCleanTemplate();

  getDb().prepare("INSERT INTO groups (name, kind) VALUES ('مسار مش دفعة', 'path')").run();
  const opened = openCleanPath({ startDate: "2027-08-08" });
  assert.ok(opened.ok, opened.ok ? "" : opened.error);
  if (!opened.ok) {
    return;
  }

  const { groups, forms } = listCleanOptions();
  assert.ok(!groups.some((group) => group.name === "مسار مش دفعة"), "مجموعة `path` ما بتنعرض أصلاً");

  const taken = groups.find((group) => group.id === opened.groupId);
  assert.ok(taken);
  assert.equal(taken.journeyId, opened.journeyId, "والمأخودة بتقول مين ماخدها");

  const form = forms.find((row) => row.id === opened.formId);
  assert.ok(form);
  assert.equal(form.journeyId, opened.journeyId);
  assert.equal(form.groupId, opened.groupId);
});

test("🔒 بلا صلاحية استمارات ما بتنقل استمارة من مجموعة لمجموعة", async () => {
  const { openCleanPath } = await import("@/app/lib/journeys/clean-path");
  const { createForm, getForm } = await import("@/app/lib/forms/store");
  const { getDb } = await import("@/app/lib/db");
  await withCleanTemplate();

  const idle = Number(
    getDb().prepare("INSERT INTO groups (name, kind) VALUES ('مجموعة تانية', 'batch')").run().lastInsertRowid
  );
  const form = createForm({ name: "استمارة على مجموعة تانية", groupId: idle, fromTemplate: true });

  const refused = openCleanPath({ startDate: "2027-09-12", formId: form.id, mayMoveForm: false });
  assert.equal(refused.ok, false);
  if (!refused.ok) {
    assert.match(refused.error, /صلاحية «الاستمارات»/);
  }
  assert.equal(getForm(form.id)!.groupId, idle, "والاستمارة ضلّت مكانها");
});
