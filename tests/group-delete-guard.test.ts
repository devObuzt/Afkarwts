import test from "node:test";
import assert from "node:assert/strict";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

test("🔴 مجموعة مربوط فيها مسار ما بتنحذف — بتوخد معها الدفعة واستمارتها", async () => {
  const { createGroup, deleteGroup, getGroup, groupBlockers, getDb } = await import("@/app/lib/db");
  const { createTemplate, createStep, createJourney } = await import("@/app/lib/journeys/store");
  const { createForm } = await import("@/app/lib/forms/store");

  const group = createGroup("دفعة للاختبار");
  const template = createTemplate({ name: "مسار للاختبار" });
  createStep({
    templateId: template.id,
    week: 1,
    weekday: 3,
    sendTime: "14:00",
    templateName: "x",
    templateLanguage: "ar",
    bodyParams: [],
    templatePreview: "x"
  });
  createJourney({ templateId: template.id, groupId: group.id, anchorDate: "2026-12-06" });
  createForm({ name: "استمارة للاختبار", groupId: group.id });

  assert.deepEqual(groupBlockers(group.id), { journeys: 1, forms: 1, campaigns: 0 });

  const result = deleteGroup(group.id);
  assert.equal(result.ok, false);
  assert.ok(getGroup(group.id), "المجموعة لازم تضل موجودة");
  // والأهم: المسار والاستمارة ضلّوا — هاد اللي الحارس موجود لأجله.
  assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM journeys WHERE group_id = ?").get(group.id) as { n: number }).n, 1);
  assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM forms WHERE group_id = ?").get(group.id) as { n: number }).n, 1);
});

test("مجموعة ما حدا مربوط فيها بتنحذف، والمنتسبين بيضلّوا", async () => {
  const { createGroup, deleteGroup, getGroup, addMembersToGroup, createMember, getMember } = await import("@/app/lib/db");

  const group = createGroup("مجموعة فاضية");
  const member = createMember({ name: "تجربة", phone: "+972500000111" });
  addMembersToGroup(group.id, [member.id]);

  const result = deleteGroup(group.id);
  assert.equal(result.ok, true);
  assert.equal(getGroup(group.id), null);
  // 🔑 المجموعة بتنحذف والإنسان لأ: الصف تبعه هو نفس المحادثة وتاريخها.
  assert.ok(getMember(member.id), "المنتسب لازم يضل");
});
