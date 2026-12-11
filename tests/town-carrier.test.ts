import assert from "node:assert/strict";
import test from "node:test";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

test("البلد اللي بجدول المناطق بتاخد شركتها بلا ما حدا يختار", async () => {
  const { carrierOfTown } = await import("@/app/lib/delivery/town-carrier");
  assert.equal(carrierOfTown(["سخنين"]), "shad1");
  assert.equal(carrierOfTown(["القدس"]), "roadfn");
});

test("🔑 بلد مش بالجدول بترجّع null — سؤال مفتوح مش تخمين", async () => {
  const { carrierOfTown } = await import("@/app/lib/delivery/town-carrier");
  assert.equal(carrierOfTown(["بلد ما خلقت"]), null);
});

test("🔑 الاختيار بينحفظ على البلد — فبيشتغل على كل تسجيلاتها، وعلى الجايين", async () => {
  const { carrierOfTown, setTownCarrier } = await import("@/app/lib/delivery/town-carrier");

  assert.equal(carrierOfTown(["بلدة الاختبار"]), null, "قبل الاختيار");
  setTownCarrier("بلدة الاختبار", "shad1");
  assert.equal(carrierOfTown(["بلدة الاختبار"]), "shad1");
  // نفس البلد بتشكيل تاني — المفتاح مسوّى، فلازم تطابق.
  assert.equal(carrierOfTown(["بلده الاختبار"]), "shad1", "«بلده الاختبار» و«بلدة الاختبار» نفس البلد");
  assert.equal(carrierOfTown(["  بلدة الاختبار "]), "shad1");
});

test("الاختيار بالإيد بيسبق جدول المناطق", async () => {
  const { carrierOfTown, setTownCarrier } = await import("@/app/lib/delivery/town-carrier");

  assert.equal(carrierOfTown(["سخنين"]), "shad1");
  setTownCarrier("سخنين", "roadfn");
  assert.equal(carrierOfTown(["سخنين"]), "roadfn", "قرار وسام بيغلب الجدول");
});

test("🔑 مين قرّر بينحفظ مع القرار — بلاه «ليش هاي البلد صارت هيك؟» بلا جواب", async () => {
  const { getDb } = await import("@/app/lib/db");
  const { setTownCarrier } = await import("@/app/lib/delivery/town-carrier");
  const { normalizeTown } = await import("@/app/lib/forms/regions");

  setTownCarrier("بلدة القرار", "roadfn", "وسام");
  const row = getDb()
    .prepare("SELECT updated_by FROM town_carriers WHERE town = ?")
    .get(normalizeTown("بلدة القرار")) as { updated_by: string };
  assert.equal(row.updated_by, "وسام");
});

test("الشيل بيرجّعها للجدول، مش بيخلّيها فاضية", async () => {
  const { carrierOfTown, setTownCarrier } = await import("@/app/lib/delivery/town-carrier");

  setTownCarrier("عرابة", "roadfn");
  assert.equal(carrierOfTown(["عرابة"]), "roadfn");
  setTownCarrier("عرابة", null);
  assert.equal(carrierOfTown(["عرابة"]), "shad1", "رجعت لجدول المناطق");
});

test("🔴 الطلبية اللي بلدها بلا شركة بتضل موقوفة — والسبب بيقول وين ينتحلّ", async () => {
  const { getDb } = await import("@/app/lib/db");
  const { setTownCarrier } = await import("@/app/lib/delivery/town-carrier");
  const { planParcels } = await import("@/app/lib/delivery/parcels");

  const db = getDb();
  const group = db.prepare("INSERT INTO groups (name) VALUES ('دفعة توصيل') RETURNING id").get() as { id: number };
  const form = db
    .prepare("INSERT INTO forms (name, token, group_id) VALUES ('توصيل', 'tok-carrier', ?) RETURNING id")
    .get(group.id) as { id: number };
  // `map_to` هو اللي بيعرّف عمود البلد — مش عنوان السؤال.
  const fields = (
    [
      ["الاسم", "name"],
      ["رقم الهاتف", "phone"],
      ["البلدة", "city"],
      ["العنوان بالتفصيل", ""]
    ] as const
  ).map(
    ([label, mapTo], at) =>
      (
        db
          .prepare(
            "INSERT INTO form_fields (form_id, label, kind, position, map_to) VALUES (?, ?, 'text', ?, ?) RETURNING id"
          )
          .get(form.id, label, at, mapTo) as { id: number }
      ).id
  );
  const submission = db
    .prepare("INSERT INTO form_submissions (form_id, state) VALUES (?, 'added') RETURNING id")
    .get(form.id) as { id: number };
  const values = ["ميّ طنس", "0501112233", "بلد مجهولة", "شارع 1"];
  for (const [at, fieldId] of fields.entries()) {
    db.prepare("INSERT INTO form_answers (submission_id, field_id, label, value) VALUES (?, ?, ?, ?)").run(
      submission.id,
      fieldId,
      ["الاسم", "رقم الهاتف", "البلدة", "العنوان بالتفصيل"][at],
      values[at]
    );
  }

  const before = planParcels(form.id);
  const blocked = before?.parcels[0];
  assert.equal(blocked?.carrier, null);
  assert.ok(
    blocked?.problems.some((problem) => problem.includes("شركة التوصيل")),
    `السبب لازم يسمّي العمود، وهو: ${blocked?.problems.join(" | ")}`
  );

  setTownCarrier("بلد مجهولة", "shad1");
  const after = planParcels(form.id);
  assert.equal(after?.parcels[0].carrier, "shad1");
  assert.ok(
    !after?.parcels[0].problems.some((problem) => problem.includes("شركة التوصيل")),
    `وقفة الشركة بتنفكّ: ${after?.parcels[0].problems.join(" | ")}`
  );
});
