import assert from "node:assert/strict";
import test from "node:test";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

/**
 * الضمّ على المسار بيفتح صفّ بتقرير الاستمارات حتى لو ما عبّى الاستمارة
 * (طلب وسام 17.12: «إضافة منتسب للمسار هي إضافة كمان لتقرير
 * الاستمارات»).
 */

let seq = 0;

async function freshForm(name = "دفعة") {
  const { createGroup } = await import("@/app/lib/db");
  const { createForm, addField } = await import("@/app/lib/forms/store");
  const group = createGroup(`${name} ${++seq}`);
  const form = createForm({ name: `استمارة ${group.id}`, groupId: group.id });
  addField(form.id, { label: "الاسم", kind: "text", required: true, mapsTo: "name" });
  addField(form.id, { label: "التلفون", kind: "phone", required: true, mapsTo: "phone" });
  addField(form.id, { label: "البلد", kind: "text", required: false, mapsTo: "city" });
  addField(form.id, { label: "حامل؟", kind: "choice", required: false, options: ["آه", "لأ"] });
  return { groupId: group.id, formId: form.id };
}

async function person(name: string, city = "مجد الكروم") {
  const { createMember } = await import("@/app/lib/db");
  seq += 1;
  return createMember({ name, phone: `+97252300${String(1000 + seq)}`, city, notes: "" });
}

test("منتسب انضاف بالإيد بياخد صفّ بالتقرير، وخاناته اللي بنعرفها معبّاية", async () => {
  const { ensureSubmissionForMember } = await import("@/app/lib/forms/enroll-row");
  const { submissionGrid } = await import("@/app/lib/forms/report");
  const { groupId, formId } = await freshForm();
  const member = await person("سلام حاج");

  const row = ensureSubmissionForMember({
    memberId: member.id,
    groupId,
    name: member.name,
    phone: member.phone,
    city: member.city
  });

  assert.ok(row?.created);
  const grid = submissionGrid(formId)!;
  assert.equal(grid.rows.length, 1);
  assert.equal(grid.rows[0].memberId, member.id);
  // الاسم والتلفون والبلد بيبانوا بالجدول — مش سطر فاضي ما حدا بيعرف مين هو
  assert.ok(grid.rows[0].cells.includes("سلام حاج"));
  assert.ok(grid.rows[0].cells.includes(member.phone));
  assert.ok(grid.rows[0].cells.includes("مجد الكروم"));
  // والسؤال اللي ما حدا جاوبه بيضل فاضي — فاضي معناها «لسّه ما انعرف»
  const pregnant = grid.columns.indexOf("حامل؟");
  assert.equal(grid.rows[0].cells[pregnant], "");
});

test("🔒 ولا بيتكرّر: نفس الرقم ما بيفتح صفّ تاني", async () => {
  const { ensureSubmissionForMember } = await import("@/app/lib/forms/enroll-row");
  const { submissionGrid } = await import("@/app/lib/forms/report");
  const { groupId, formId } = await freshForm();
  const member = await person("ريم خطيب");

  const first = ensureSubmissionForMember({
    memberId: member.id,
    groupId,
    name: member.name,
    phone: member.phone
  });
  const again = ensureSubmissionForMember({
    memberId: member.id,
    groupId,
    name: member.name,
    phone: member.phone
  });

  assert.equal(again?.created, false);
  assert.equal(again?.submissionId, first?.submissionId);
  assert.equal(submissionGrid(formId)!.rows.length, 1);
});

test("🔒 واللي سجّلت بالاستمارة قبل ما تنضاف: صفّها بينربط فيها، ما بينعاد", async () => {
  const { getDb } = await import("@/app/lib/db");
  const { ensureSubmissionForMember } = await import("@/app/lib/forms/enroll-row");
  const { groupId, formId } = await freshForm();
  const member = await person("خديجة شيخ أحمد");

  getDb()
    .prepare("INSERT INTO form_submissions (form_id, state, name, phone) VALUES (?, 'new', ?, ?)")
    .run(formId, member.name, member.phone);
  const existing = Number(
    (getDb().prepare("SELECT MAX(id) AS id FROM form_submissions").get() as { id: number }).id
  );

  const row = ensureSubmissionForMember({
    memberId: member.id,
    groupId,
    name: member.name,
    phone: member.phone
  });

  assert.equal(row?.created, false);
  assert.equal(row?.submissionId, existing);
  const linked = getDb().prepare("SELECT member_id FROM form_submissions WHERE id = ?").get(existing) as {
    member_id: number;
  };
  assert.equal(linked.member_id, member.id);
});

test("مجموعة بلا استمارة ما بتنهار — بترجّع null وبس", async () => {
  const { createGroup } = await import("@/app/lib/db");
  const { ensureSubmissionForMember } = await import("@/app/lib/forms/enroll-row");
  const group = createGroup(`بلا استمارة ${++seq}`);
  const member = await person("لؤي ريان");

  assert.equal(
    ensureSubmissionForMember({
      memberId: member.id,
      groupId: group.id,
      name: member.name,
      phone: member.phone
    }),
    null
  );
});

test("الاستمارة المفتوحة بتسبق المسكّرة", async () => {
  const { createGroup } = await import("@/app/lib/db");
  const { createForm, setFormStatus } = await import("@/app/lib/forms/store");
  const { formForGroup } = await import("@/app/lib/forms/enroll-row");
  const group = createGroup(`دفعتين ${++seq}`);
  const open = createForm({ name: "المفتوحة", groupId: group.id });
  const later = createForm({ name: "الأحدث", groupId: group.id });
  setFormStatus(later.id, "closed");

  assert.equal(formForGroup(group.id), open.id);
});

test("الضمّ على المسار بيفتح الصفوف — وبيعدّهن", async () => {
  const { createTemplate, createJourney } = await import("@/app/lib/journeys/store");
  const { joinMembers } = await import("@/app/lib/journeys/join");
  const { submissionGrid } = await import("@/app/lib/forms/report");
  const { groupId, formId } = await freshForm("مسار");
  const journey = createJourney({
    templateId: createTemplate({ name: "كلين" }).id,
    groupId,
    anchorDate: "2026-12-21"
  });

  const result = joinMembers(journey.id, {
    rows: [
      { name: "نور هواري", phone: "0523301001", city: "عرابة" },
      { name: "مجد علي", phone: "0523301002", city: "سخنين" }
    ],
    steps: [],
    formLink: false
  });

  assert.equal(result.added, 2);
  assert.equal(result.registered, 2);
  const grid = submissionGrid(formId)!;
  assert.equal(grid.rows.length, 2);
  assert.ok(grid.rows.every((row) => row.memberId !== null));
});

test("🔴 الصفّ المفتوح بالضمّ ما بيلغي استحقاق رابط الاستمارة", async () => {
  const { getDb } = await import("@/app/lib/db");
  const { createForm } = await import("@/app/lib/forms/store");
  const { createTemplate, createJourney } = await import("@/app/lib/journeys/store");
  const { joinMembers } = await import("@/app/lib/journeys/join");
  const { owedFormLinks } = await import("@/app/lib/journeys/form-link");
  const { createGroup } = await import("@/app/lib/db");

  const group = createGroup(`كلين رابط ${++seq}`);
  const form = createForm({ name: "استمارة الدفعة", groupId: group.id });
  const journey = createJourney({
    templateId: createTemplate({ name: "كلين" }).id,
    groupId: group.id,
    anchorDate: "2026-12-21"
  });
  getDb().prepare("UPDATE journeys SET kind = 'clean', form_id = ? WHERE id = ?").run(form.id, journey.id);

  joinMembers(
    journey.id,
    { rows: [{ name: "بدها الرابط", phone: "0523302001" }], steps: [], formLink: true },
    new Date("2026-12-17T10:00:00.000Z")
  );

  const owed = owedFormLinks(journey.id);
  assert.equal(owed.length, 1, "انفتحلها صفّ بس لسّه ما عبّت — فالرابط مستحق");
});

test("🔑 ولما تعبّي الاستمارة بتعبّي صفّها هو — مش صفّ تاني", async () => {
  const { getDb, createGroup } = await import("@/app/lib/db");
  const { createForm, addField, recordSubmission } = await import("@/app/lib/forms/store");
  const { ensureSubmissionForMember } = await import("@/app/lib/forms/enroll-row");
  const { markNotesForMember } = await import("@/app/lib/forms/notes");
  const { submissionGrid } = await import("@/app/lib/forms/report");

  const group = createGroup(`تعبئة لاحقة ${++seq}`);
  const form = createForm({ name: "استمارة", groupId: group.id });
  const nameField = addField(form.id, { label: "الاسم", kind: "text", required: true, mapsTo: "name" });
  const phoneField = addField(form.id, { label: "التلفون", kind: "phone", required: true, mapsTo: "phone" });
  const pregnant = addField(form.id, { label: "حامل؟", kind: "choice", required: false, options: ["آه", "لأ"] });

  const member = await person("هناء عامر");
  const opened = ensureSubmissionForMember({
    memberId: member.id,
    groupId: group.id,
    name: member.name,
    phone: member.phone
  })!;
  markNotesForMember(member.id, ["shaper"], group.id);

  const filled = recordSubmission(form.id, [
    { fieldId: nameField.id, value: "هناء عامر الحقيقي" },
    { fieldId: phoneField.id, value: member.phone },
    { fieldId: pregnant.id, value: "لأ" }
  ]);

  assert.equal(filled, opened.submissionId, "نفس الصف");
  const grid = submissionGrid(form.id)!;
  assert.equal(grid.rows.length, 1, "🔴 صفّين بنفس الرقم بيطلعوا «مكرّر» وبتنشطب وحدة");
  // اسمها اللي كتبته هي بيغلب اللي كتبناه إحنا
  assert.ok(grid.rows[0].cells.includes("هناء عامر الحقيقي"));
  assert.equal(grid.rows[0].cells[grid.columns.indexOf("حامل؟")], "لأ");
  // و«نعم» اللي انكتبت قبل التعبئة ضلّت
  assert.equal(grid.rows[0].notes.shaper, "نعم");
  const source = getDb().prepare("SELECT source FROM form_submissions WHERE id = ?").get(filled) as {
    source: string;
  };
  assert.equal(source.source, "form", "صارت تعبئة حقيقية — فما عاد إلها رابط مستحق");
});
