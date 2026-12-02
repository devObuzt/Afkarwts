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
