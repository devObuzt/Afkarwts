import assert from "node:assert/strict";
import test from "node:test";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

/**
 * أعمدة OCEAN وSHAPER بتقرير الاستمارات بتتعلّم «نعم» لحالها ساعة
 * اختيار المنتَج (طلب وسام 17.12).
 */

let seq = 0;

async function person(name: string) {
  const { createMember } = await import("@/app/lib/db");
  seq += 1;
  return createMember({ name, phone: `+97252000${String(1000 + seq)}`, notes: "" });
}

/** استمارة بمجموعة، ومنتسبة مسجّلة فيها. بترجّع معرّف التسجيل. */
async function registered(memberId: number, groupId: number) {
  const { createForm } = await import("@/app/lib/forms/store");
  const { getDb } = await import("@/app/lib/db");
  const form = createForm({ name: `دفعة ${groupId}`, groupId });
  getDb()
    .prepare("INSERT INTO form_submissions (form_id, state, member_id, name, phone) VALUES (?, 'added', ?, '', '')")
    .run(form.id, memberId);
  return Number((getDb().prepare("SELECT MAX(id) AS id FROM form_submissions").get() as { id: number }).id);
}

async function noteOf(submissionId: number, key: string) {
  const { getDb } = await import("@/app/lib/db");
  const row = getDb()
    .prepare("SELECT value FROM submission_notes WHERE submission_id = ? AND key = ?")
    .get(submissionId, key) as { value: string } | undefined;
  return row?.value ?? "";
}

test("أوشن كلين بتعلّم OCEAN وSHAPER — المعرفة بلائحة المنتجات مش بالكود", async () => {
  const { convertToMember } = await import("@/app/lib/members/convert");
  const { createGroup } = await import("@/app/lib/db");

  const group = createGroup("دفعة كلين أوشن");
  const member = await person("سلمى");
  const submission = await registered(member.id, group.id);

  const result = convertToMember(
    {
      memberId: member.id,
      name: "سلمى",
      hebrewName: "",
      paid: true,
      method: 3,
      paymentId: null,
      products: ["ocean-clean"],
      formGroupId: group.id,
      mayLinkPayment: false
    },
    1
  );

  assert.equal(result.ok, true);
  assert.equal(await noteOf(submission, "ocean"), "نعم");
  assert.equal(await noteOf(submission, "shaper"), "نعم");
});

test("أسبوع كلين لحاله ما بيعلّم ولا عمود", async () => {
  const { convertToMember } = await import("@/app/lib/members/convert");
  const { createGroup } = await import("@/app/lib/db");

  const group = createGroup("دفعة كلين عادية");
  const member = await person("هناء");
  const submission = await registered(member.id, group.id);

  convertToMember(
    {
      memberId: member.id,
      name: "هناء",
      hebrewName: "",
      paid: true,
      method: 3,
      paymentId: null,
      products: ["clean"],
      formGroupId: group.id,
      mayLinkPayment: false
    },
    1
  );

  assert.equal(await noteOf(submission, "ocean"), "");
  assert.equal(await noteOf(submission, "shaper"), "");
});

test("🔒 اللي كتبته أفكار بإيدها ما بينداس عليه", async () => {
  const { convertToMember } = await import("@/app/lib/members/convert");
  const { createGroup } = await import("@/app/lib/db");
  const { setNote } = await import("@/app/lib/forms/notes");

  const group = createGroup("دفعة فيها قرار");
  const member = await person("ليلى");
  const submission = await registered(member.id, group.id);
  setNote(submission, "shaper", "لأ — ما بدها");

  convertToMember(
    {
      memberId: member.id,
      name: "ليلى",
      hebrewName: "",
      paid: true,
      method: 3,
      paymentId: null,
      products: ["shaper"],
      formGroupId: group.id,
      mayLinkPayment: false
    },
    1
  );

  assert.equal(await noteOf(submission, "shaper"), "لأ — ما بدها");
});

test("🔑 بتعلّم استمارة الدفعة، مش استمارات دفعات راحت", async () => {
  const { convertToMember } = await import("@/app/lib/members/convert");
  const { createGroup } = await import("@/app/lib/db");

  const member = await person("وفاء");
  const old = await registered(member.id, createGroup("دفعة قديمة").id);
  const now = createGroup("دفعة هالشهر");
  const fresh = await registered(member.id, now.id);

  convertToMember(
    {
      memberId: member.id,
      name: "وفاء",
      hebrewName: "",
      paid: true,
      method: 3,
      paymentId: null,
      products: ["shaper"],
      formGroupId: now.id,
      mayLinkPayment: false
    },
    1
  );

  assert.equal(await noteOf(fresh, "shaper"), "نعم");
  assert.equal(await noteOf(old, "shaper"), "");
});

test("منتسبة بلا أي استمارة بتتحوّل عادي — التعليم ما بيكسر التحويل", async () => {
  const { convertToMember } = await import("@/app/lib/members/convert");
  const member = await person("نور");

  const result = convertToMember(
    {
      memberId: member.id,
      name: "نور",
      hebrewName: "",
      paid: false,
      method: null,
      paymentId: null,
      products: ["shaper"],
      mayLinkPayment: false
    },
    1
  );

  assert.equal(result.ok, true);
  assert.deepEqual(result.ok && result.marked, []);
});

test("بلا مجموعة بتعلّم آخر استمارة غير مرفوضة", async () => {
  const { convertToMember } = await import("@/app/lib/members/convert");
  const { createGroup, getDb } = await import("@/app/lib/db");

  const member = await person("رنا");
  const first = await registered(member.id, createGroup("أولى").id);
  const last = await registered(member.id, createGroup("أخيرة").id);
  // المرفوضة ما بتنعدّ حتى لو هي الأحدث.
  const rejected = await registered(member.id, createGroup("مرفوضة").id);
  getDb().prepare("UPDATE form_submissions SET state = 'rejected' WHERE id = ?").run(rejected);

  convertToMember(
    {
      memberId: member.id,
      name: "رنا",
      hebrewName: "",
      paid: false,
      method: null,
      paymentId: null,
      products: ["shaper"],
      mayLinkPayment: false
    },
    1
  );

  assert.equal(await noteOf(last, "shaper"), "نعم");
  assert.equal(await noteOf(first, "shaper"), "");
  assert.equal(await noteOf(rejected, "shaper"), "");
});
