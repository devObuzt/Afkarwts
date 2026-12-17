import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

/**
 * حذف جهات الاتصال بالجملة (طلب وسام 17.12: «أمحاهم كلهم ككونتاكت،
 * زي التستات»).
 */

let seq = 0;

async function person(name: string) {
  const { createMember } = await import("@/app/lib/db");
  seq += 1;
  return createMember({ name, phone: `+97254000${String(1000 + seq)}`, notes: "" });
}

test("المعاينة بتقول شو معلّق فيه قبل ما يروح", async () => {
  const { eraseImpact } = await import("@/app/lib/members/erase-many");
  const { getDb } = await import("@/app/lib/db");

  const member = await person("صفّ فيه تاريخ");
  getDb()
    .prepare(
      "INSERT INTO messages (member_id, direction, body, status) VALUES (?, 'incoming', 'مرحبا', 'received')"
    )
    .run(member.id);

  const impact = eraseImpact(member.id);
  assert.equal(impact?.messages, 1);
  assert.equal(impact?.blocked, "");
});

test("🔒 اللي إله دفعة بمورنينج ما بينمحى بالجملة", async () => {
  const { eraseMany, eraseImpact } = await import("@/app/lib/members/erase-many");
  const { getDb, getMember } = await import("@/app/lib/db");

  const member = await person("دافعة");
  getDb()
    .prepare(
      `INSERT INTO payments (morning_id, paid_on, amount, client_name, client_phone, methods, member_id)
       VALUES ('m-1', '2026-12-10', 490, '', ?, '[3]', ?)`
    )
    .run(member.phone, member.id);

  assert.match(eraseImpact(member.id)?.blocked ?? "", /دفعة/);

  const result = eraseMany([member.id]);
  assert.equal(result.deleted.length, 0);
  assert.equal(result.skipped.length, 1);
  assert.ok(getMember(member.id), "الصف لازم يضل موجود");
});

test("🔒 واللي على مسار شغّال كمان — و`force` بيتجاوز بوعي", async () => {
  const { eraseMany } = await import("@/app/lib/members/erase-many");
  const { getDb, getMember } = await import("@/app/lib/db");

  const { createGroup } = await import("@/app/lib/db");
  const { createJourney, createTemplate } = await import("@/app/lib/journeys/store");

  const member = await person("على مسار");
  const journey = createJourney({
    templateId: createTemplate({ name: "كلين" }).id,
    groupId: createGroup("دفعة المسار").id,
    anchorDate: "2026-12-20"
  });
  getDb()
    .prepare("INSERT INTO journey_enrollments (journey_id, member_id, state) VALUES (?, ?, 'active')")
    .run(journey.id, member.id);

  assert.equal(eraseMany([member.id]).skipped.length, 1);
  assert.ok(getMember(member.id));

  const forced = eraseMany([member.id], { force: true });
  assert.equal(forced.deleted.length, 1);
  assert.equal(getMember(member.id), null);
});

test("الصفّ التجريبي بينمحى، واللي معه دفعة بنفس الطلب بيضل", async () => {
  const { eraseMany } = await import("@/app/lib/members/erase-many");
  const { getDb, getMember } = await import("@/app/lib/db");

  const test1 = await person("تجربة ١");
  const test2 = await person("تجربة ٢");
  const real = await person("منتسبة حقيقية");
  getDb()
    .prepare(
      `INSERT INTO payments (morning_id, paid_on, amount, client_name, client_phone, methods, member_id)
       VALUES ('m-2', '2026-12-10', 690, '', ?, '[3]', ?)`
    )
    .run(real.phone, real.id);

  const result = eraseMany([test1.id, test2.id, real.id]);
  assert.equal(result.deleted.length, 2);
  assert.equal(result.skipped.length, 1);
  assert.equal(getMember(test1.id), null);
  assert.equal(getMember(test2.id), null);
  assert.ok(getMember(real.id));
});

test("🔑 الدفعة بتضل بالدفاتر بعد الحذف — بتنفكّ وبس", async () => {
  const { eraseMany } = await import("@/app/lib/members/erase-many");
  const { getDb } = await import("@/app/lib/db");

  const member = await person("دافعة تانية");
  getDb()
    .prepare(
      `INSERT INTO payments (morning_id, paid_on, amount, client_name, client_phone, methods, member_id)
       VALUES ('m-3', '2026-12-10', 300, '', ?, '[3]', ?)`
    )
    .run(member.phone, member.id);

  eraseMany([member.id], { force: true });

  const payment = getDb().prepare("SELECT amount, member_id FROM payments WHERE morning_id = 'm-3'").get() as {
    amount: number;
    member_id: number | null;
  };
  assert.equal(payment.amount, 300);
  assert.equal(payment.member_id, null);
});

test("🔒 الطريق بيمرق على معاينة: بلا `go` ما بينمحي إشي", () => {
  const source = readFileSync("app/api/members/erase-many/route.ts", "utf8");
  assert.ok(source.includes("if (!body.go)"), "لازم يرجّع المعاينة قبل أي حذف");
  assert.ok(source.includes('requireApi("people.delete")'), "لازم يكون محروس بصلاحية الحذف");
  assert.ok(source.includes("ERASE_MANY_LIMIT"), "لازم يكون في سقف للطلب الواحد");
});
