import { strict as assert } from "node:assert";
import test from "node:test";
import { carrierAddress, carrierPhone, latinDigits } from "../app/lib/delivery/parcels";
import { carrierFor, CARRIERS } from "../app/lib/delivery/carriers";

test("الأرقام العربية-الهندية بترجع لاتينية", () => {
  assert.equal(latinDigits("بيت ٣أ"), "بيت 3أ");
  assert.equal(latinDigits("شارع عدن ٢٦"), "شارع عدن 26");
  assert.equal(latinDigits("شارع 12"), "شارع 12");
  // الفارسية كمان: نفس الشكل بلوحة مفاتيح تانية.
  assert.equal(latinDigits("۴۵"), "45");
});

test("التلفون بينطلع بالشكل اللي الشركة بتقبله", () => {
  for (const given of ["+972545849940", "972545849940", "0545849940", "054-584-9940", "٠٥٤٥٨٤٩٩٤٠"]) {
    assert.equal(carrierPhone(given), "0545849940", `فشل على ${given}`);
  }
});

test("🔴 رقم الضفة بيضل بمفتاح دولته", () => {
  // بلا المفتاح «0594183188» بينقرا كرقم إسرائيلي، والسائق الإسرائيلي
  // ما بيوصل رام الله أصلاً.
  assert.equal(carrierPhone("+970594183188"), "+970594183188");
  assert.equal(carrierPhone("970594183188"), "+970594183188");
});

test("🔴 البلد لازم تكون جوّا العنوان — شدوان ما إلها حقل بلد", () => {
  // عنوان حقيقي من الدفعة: بلا بلد خالص.
  assert.equal(carrierAddress("אום אל-פחם", "الظهر، شارع الطيب صالح، بيت ٣أ"), "אום אל-פחם - الظهر، شارع الطيب صالح، بيت 3أ");
});

test("البلد ما بتنكرّر لما تكون مكتوبة بالتفصيل أصلاً", () => {
  assert.equal(carrierAddress("جسر الزرقاء", "جسر الزرقاء\nشارع الموارس \nرقم البيت ٤٥"), "جسر الزرقاء - شارع الموارس - رقم البيت 45");
});

test("السطور الجديدة بتنلمّ لسطر واحد", () => {
  const out = carrierAddress("اللد", "شارع\nالقدس\n\n12");
  assert.ok(!out.includes("\n"), `لسّه فيه نزول سطر: ${out}`);
  assert.equal(out, "اللد - شارع - القدس - 12");
});

test("العنوان ما بيعدّي 300 حرف", () => {
  assert.ok(carrierAddress("طمرة", "ش".repeat(500)).length <= 300);
});

test("عنوان فاضي بيرجّع البلد لحالها، والعكس", () => {
  assert.equal(carrierAddress("سخنين", ""), "سخنين");
  assert.equal(carrierAddress("", "شارع 5"), "شارع 5");
});

test("🔑 القدس لرود فينيتي — وسام سمّاها بالاسم", () => {
  assert.equal(carrierFor("jerusalem"), "roadfn");
  assert.equal(carrierFor("north"), "shad1");
  assert.equal(carrierFor("center"), "roadfn");
  assert.equal(carrierFor("south"), "roadfn");
  assert.equal(carrierFor("westbank"), "roadfn");
});

test("⚠️ بلد بلا منطقة ما بتنبعت لولا شركة", () => {
  assert.equal(carrierFor(null), null);
});

test("ولا منطقة عند شركتين، وكل المناطق مغطّاة", () => {
  const all = [...CARRIERS.shad1.regions, ...CARRIERS.roadfn.regions];
  assert.equal(new Set(all).size, all.length, "في منطقة عند شركتين");
  for (const region of ["north", "center", "south", "jerusalem", "westbank"] as const) {
    assert.ok(all.includes(region), `${region} بلا شركة`);
  }
});
