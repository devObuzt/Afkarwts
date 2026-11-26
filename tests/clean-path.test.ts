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
