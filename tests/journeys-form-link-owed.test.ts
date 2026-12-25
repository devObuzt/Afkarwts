import test from "node:test";
import assert from "node:assert/strict";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

/**
 * 🔴 دفعة بتنفتح على استمارة **انبعت وانعبّت خلص** ما بتعيد بعث رابطها.
 *
 * «استحقاق الرابط» كان معناه «إحنا ما بعتناه» وبس. ولمّا صار ينفع تنفتح
 * دفعة على استمارة موجودة، صار هاد غلط: دفعة Clean 13.12 الحقيقية
 * رابطها انبعت بالإيد و٤٤ منتسبة عبّوه — فأول تشغيلة للمسار كانت رح
 * تبعتلهن الرابط من جديد.
 */
test("اللي عبّت الاستمارة خلص ما بتستحق رابطها — ومعها تلفون التسليم المفروز", async () => {
  const { createTemplate, createStep, syncEnrollments } = await import("@/app/lib/journeys/store");
  const { setCleanTemplate, openCleanPath } = await import("@/app/lib/journeys/clean-path");
  const { owedFormLinks } = await import("@/app/lib/journeys/form-link");
  const { createForm } = await import("@/app/lib/forms/store");
  const { getDb, createMember } = await import("@/app/lib/db");

  const template = createTemplate({ name: "مسار كلين" });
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

  const db = getDb();
  const groupId = Number(
    db.prepare("INSERT INTO groups (name, kind) VALUES ('Clean 13.12', 'batch')").run().lastInsertRowid
  );
  const filled = createMember({ name: "عبّت", phone: "+972500000501" })!;
  const byPhone = createMember({ name: "تسليم مفروز بتلفونها", phone: "+972500000502" })!;
  const claimed = createMember({ name: "حدا عبّى برقمها", phone: "+972500000505" })!;
  const waiting = createMember({ name: "لمّا بعد", phone: "+972500000503" })!;
  for (const member of [filled, byPhone, claimed, waiting]) {
    db.prepare("INSERT INTO member_groups (member_id, group_id) VALUES (?, ?)").run(member.id, groupId);
  }

  const form = createForm({ name: "Clean 13.12", groupId, fromTemplate: true });
  // وحدة تسليمها مربوط بالمنتسبة (انحوّلت)، والتانية تسليمها **مفروز**
  // بتلفونها بلا ربط.
  db.prepare("INSERT INTO form_submissions (form_id, state, member_id, name, phone) VALUES (?, 'added', ?, ?, ?)").run(
    form.id,
    filled.id,
    filled.name,
    filled.phone
  );
  db.prepare("INSERT INTO form_submissions (form_id, state, name, phone) VALUES (?, 'added', ?, ?)").run(
    form.id,
    byPhone.name,
    byPhone.phone
  );
  // 🔒 وتسليم **جديد مش مفروز** بتلفون منتسبة تانية — تلفون مكتوب بإيد
  // اللي عبّى، فما بيسكّت رابطها.
  db.prepare("INSERT INTO form_submissions (form_id, state, name, phone) VALUES (?, 'new', ?, ?)").run(
    form.id,
    "مش هي",
    claimed.phone
  );

  const cohort = openCleanPath({ startDate: "2026-12-13", groupId, formId: form.id });
  assert.ok(cohort.ok, cohort.ok ? "" : cohort.error);
  if (!cohort.ok) {
    return;
  }

  syncEnrollments(cohort.journeyId, new Date("2026-12-08T09:00:00Z"));

  const owed = owedFormLinks(cohort.journeyId);
  assert.deepEqual(
    owed.map((item) => item.memberId).sort((a, b) => a - b),
    [claimed.id, waiting.id].sort((a, b) => a - b),
    "اللي لمّا بعد تعبّي، واللي حدا عبّى برقمها بتسليم مش مفروز"
  );
});

test("وتسليم مرفوض ما بيعتبر تعبئة — المنتسبة بتضل تستحق الرابط", async () => {
  const { createTemplate, createStep, syncEnrollments } = await import("@/app/lib/journeys/store");
  const { setCleanTemplate, openCleanPath } = await import("@/app/lib/journeys/clean-path");
  const { owedFormLinks } = await import("@/app/lib/journeys/form-link");
  const { createForm } = await import("@/app/lib/forms/store");
  const { getDb, createMember } = await import("@/app/lib/db");

  const template = createTemplate({ name: "مسار كلين ٢" });
  createStep({
    templateId: template.id,
    week: 1,
    weekday: 3,
    sendTime: "14:00",
    templateName: "clean_start_announcement_v2",
    templateLanguage: "ar",
    bodyParams: ["20.12"],
    templatePreview: "أسبوع كلين بيبلش الأحد {{1}}"
  });
  setCleanTemplate(template.id);

  const db = getDb();
  const groupId = Number(
    db.prepare("INSERT INTO groups (name, kind) VALUES ('Clean 20.12', 'batch')").run().lastInsertRowid
  );
  const rejected = createMember({ name: "تسليمها مرفوض", phone: "+972500000504" })!;
  db.prepare("INSERT INTO member_groups (member_id, group_id) VALUES (?, ?)").run(rejected.id, groupId);

  const form = createForm({ name: "Clean 20.12", groupId, fromTemplate: true });
  db.prepare(
    "INSERT INTO form_submissions (form_id, state, member_id, name, phone) VALUES (?, 'rejected', ?, ?, ?)"
  ).run(form.id, rejected.id, rejected.name, rejected.phone);

  const cohort = openCleanPath({ startDate: "2026-12-20", groupId, formId: form.id });
  assert.ok(cohort.ok, cohort.ok ? "" : cohort.error);
  if (!cohort.ok) {
    return;
  }

  syncEnrollments(cohort.journeyId, new Date("2026-12-15T09:00:00Z"));
  assert.deepEqual(
    owedFormLinks(cohort.journeyId).map((item) => item.memberId),
    [rejected.id]
  );
});

/**
 * 🔴 **رقم ناقص خانة بيطلع «انبعت» والرسالة ميتة.**
 *
 * صار بكلين 17.1 (25.12): عشرة روابط انبعتت، تنتين ما وصلوا —
 * `+9728482963` و`+9725344915`، سبع خانات بعد 972 بدل تسع. ميتا بتقبل
 * الطلب وبترجّع `wamid`، وبعدين بتكتب `failed` بالويبهوك: صفّ الإرسال
 * بيضل `sent` وولا إشي بالشاشة بيقول إنها بلا استمارة.
 */
test("الرابط اللي ماتت رسالته بينعدّ «ما وصل»، وبينبعت من جديد لما ينتصلّح الرقم", async () => {
  const { createTemplate, createStep, syncEnrollments } = await import("@/app/lib/journeys/store");
  const { setCleanTemplate, openCleanPath } = await import("@/app/lib/journeys/clean-path");
  const { formLinkState, owedFormLinks, reopenFailedFormLinksOnNewNumbers } = await import("@/app/lib/journeys/form-link");
  const { getDb, createMember, createMessage, updateMessageStatus, updateMemberPhone } = await import("@/app/lib/db");

  const template = createTemplate({ name: "كلين" });
  createStep({
    templateId: template.id, week: 1, weekday: 3, sendTime: "14:00",
    templateName: "clean_start_announcement_v2", templateLanguage: "ar", bodyParams: ["17.1"],
    templatePreview: "بيبلش {{1}}"
  });
  setCleanTemplate(template.id);

  const cohort = openCleanPath({ startDate: "2027-01-17" });
  assert.ok(cohort.ok, cohort.ok ? "" : cohort.error);
  if (!cohort.ok) return;

  const db = getDb();
  // الدفعة بتنفتح مسودّة — والإعادة بتشتغل على الشغّال وبس.
  db.prepare("UPDATE journeys SET status = 'active', activated_at = CURRENT_TIMESTAMP WHERE id = ?").run(cohort.journeyId);
  const broken = createMember({ name: "رقمها ناقص", phone: "+9728482963" })!;
  db.prepare("INSERT INTO member_groups (member_id, group_id) VALUES (?, ?)").run(broken.id, cohort.groupId);
  syncEnrollments(cohort.journeyId, new Date());
  const enrollment = db
    .prepare("SELECT id FROM journey_enrollments WHERE journey_id = ?")
    .get(cohort.journeyId) as { id: number };

  // زي ما بيصير بالإنتاج: ميتا قبلت، فانكتب «sent»، وبعدين ماتت.
  const message = createMessage({
    memberId: broken.id, direction: "outgoing", body: "رابط", status: "pending", sendKey: "clean_form_link"
  });
  db.prepare("UPDATE messages SET sent_to_phone = ? WHERE id = ?").run(broken.phone, message.id);
  db.prepare(
    "INSERT INTO journey_form_sends (enrollment_id, form_id, state, message_id) VALUES (?, ?, 'sent', ?)"
  ).run(enrollment.id, cohort.formId, message.id);
  updateMessageStatus(message.id, { status: "failed", error: "Something went wrong" });

  // وجنب اسمها بالشاشة: «الرابط ما وصل».
  const { formLinkByEnrollment } = await import("@/app/lib/journeys/form-link");
  assert.equal(formLinkByEnrollment(cohort.journeyId).get(enrollment.id), "failed");

  // الشاشة لازم تقول «ما وصل» — مش «انبعت».
  const state = formLinkState(cohort.journeyId);
  assert.equal(state.reached, 0);
  assert.deepEqual(state.failed.map((row) => row.phone), ["+9728482963"]);

  // ولا إعادة محاولة على نفس الرقم الميت: بتفشل كل تيك للأبد.
  assert.equal(reopenFailedFormLinksOnNewNumbers().reopened, 0);
  assert.equal(owedFormLinks(cohort.journeyId).length, 0);

  // وبعد ما ينتصلّح الرقم: بتصير مستحقة من جديد.
  updateMemberPhone(broken.id, "+972508482963");
  assert.equal(reopenFailedFormLinksOnNewNumbers().reopened, 1);
  assert.equal(owedFormLinks(cohort.journeyId).length, 1);

  // ومنتسبة تانية لسّه ما انبعتلها: «waiting» مش «failed» — الفرق هو
  // إذا لازم حدا يتدخّل ولا بتمشي لحالها.
  const fresh = createMember({ name: "لسّه", phone: "+972500000777" })!;
  db.prepare("INSERT INTO member_groups (member_id, group_id) VALUES (?, ?)").run(fresh.id, cohort.groupId);
  syncEnrollments(cohort.journeyId, new Date());
  const freshEnrollment = db
    .prepare("SELECT id FROM journey_enrollments WHERE journey_id = ? AND member_id = ?")
    .get(cohort.journeyId, fresh.id) as { id: number };
  assert.equal(formLinkByEnrollment(cohort.journeyId).get(freshEnrollment.id), "waiting");
});

/** الرقم الناقص بينمسك بالباب، قبل ما يصير منتسبة برقم ميت. */
test("ضمّ برقم ناقص خانة: بينرفض بالمعاينة مع سبب واضح", async () => {
  const { planRows } = await import("@/app/lib/journeys/join");
  const rows = planRows(0, [
    { name: "ناقص", phone: "9728482963" },
    { name: "تمام", phone: "0508482963" }
  ]);
  assert.match(String(rows[0]?.problem), /ناقص/);
  assert.equal(rows[1]?.problem, null);
});
