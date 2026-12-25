import test from "node:test";
import assert from "node:assert/strict";

const egg = { id: "egg", name: { ar: "بيضة" }, category: null, owner: "afkar", status: "official" as const, barcode: null, synonyms: [],
  per100: { kcal: 143, protein: 12.6, carb: 0.7, fat: 9.5 }, portions: [{ id: "pe", label: { ar: "بيضة" }, grams: 50 }] };
const cottage = { ...egg, id: "cot", per100: { kcal: 98, protein: 11, carb: 3.4, fat: 4.3 }, portions: [{ id: "pc", label: { ar: "علبة" }, grams: 250 }] };

test("a row's values are the server's: grams × qty × per100, kcal whole, the rest one decimal; Arabic digits count", async () => {
  const { rowValues } = await import("@/app/lib/afkar-app/meal-math");
  assert.deepEqual(rowValues(egg, "pe", "2"), { kcal: 143, protein: 12.6, carb: 0.7, fat: 9.5 });
  assert.deepEqual(rowValues(cottage, "pc", "١"), { kcal: 245, protein: 27.5, carb: 8.5, fat: 10.8 });
  assert.deepEqual(rowValues(egg, "pe", "١٫٥"), { kcal: 107, protein: 9.5, carb: 0.5, fat: 7.1 });
  assert.equal(rowValues(egg, "pe", ""), null);
  assert.equal(rowValues(egg, "pe", "0"), null);
  assert.equal(rowValues(egg, "nope", "1"), null);
  assert.equal(rowValues(undefined, "pe", "1"), null);
});

test("a meal's totals skip what can't be counted instead of failing", async () => {
  const { mealTotals, sumValues } = await import("@/app/lib/afkar-app/meal-math");
  const foods = new Map([[egg.id, egg], [cottage.id, cottage]]);
  assert.deepEqual(mealTotals([{ food_id: "cot", portion_id: "pc", qty: 1 }, { food_id: "egg", portion_id: "pe", qty: "2" }, { food_id: "gone", portion_id: "x", qty: 1 }], foods),
    { kcal: 388, protein: 40.1, carb: 9.2, fat: 20.3 });
  assert.deepEqual(sumValues([null, undefined]), { kcal: 0, protein: 0, carb: 0, fat: 0 });
});

test("the pie splits calories from macros into whole percents that add to 100", async () => {
  const { macroSplit } = await import("@/app/lib/afkar-app/meal-math");
  assert.deepEqual(macroSplit({ kcal: 388, protein: 40.1, carb: 9.2, fat: 20.3 }), { protein: 42, carb: 10, fat: 48 });
  assert.equal(macroSplit({ kcal: 0, protein: 0, carb: 0, fat: 0 }), null);
});

test("weigh-in every 7 days over 90 is 13 days from day 1; only an even spacing reads back as 'every X'", async () => {
  const { weighInDays, weighInEvery } = await import("@/app/lib/afkar-app/meal-math");
  const days = weighInDays(7, 90);
  assert.equal(days.length, 13);
  assert.deepEqual(days.slice(0, 3), [0, 7, 14]);
  assert.equal(days.at(-1), 84);
  assert.equal(weighInEvery(days, 90), 7);
  assert.equal(weighInEvery([0, 7, 14], 21), 7);
  // The old default «1, 7» stored [0, 6]: two days are a custom list, not "every 6".
  assert.equal(weighInEvery([0, 6], 7), null);
  assert.equal(weighInEvery([0, 3, 7], 10), null);
  assert.equal(weighInEvery([], 90), null);
  assert.equal(weighInEvery([0], 90), null);
});

const v = (kcal: number) => ({ kcal, protein: 0, carb: 0, fat: 0 });

test("ما ضلّ للهدف: الناقص موجب، والزيادة بتبيّن زيادة والشريط بيوقف على 100", async () => {
  const { gapTo } = await import("@/app/lib/afkar-app/meal-math");
  // المثال اللي طلبه وسام: هدف 1800 وفطور 300 → ضلّ 1500.
  assert.deepEqual(gapTo(300, 1800), { left: 1500, over: false, share: (300 / 1800) * 100 });
  assert.deepEqual(gapTo(1800, 1800), { left: 0, over: false, share: 100 });
  // فوق الهدف: شريط مقصوص على 100 — بلاها الزيادة بتقرا «أحسن».
  assert.deepEqual(gapTo(2000, 1800), { left: -200, over: true, share: 100 });
  // كسور البروتين ما بتطلع 0.30000000000000004.
  assert.equal(gapTo(119.7, 120).left, 0.3);
  // بلا هدف ما في نسبة تنحسب — وما بتنقسم على صفر.
  assert.equal(gapTo(500, 0).share, 0);
});

test("المجموع بعد كل وجبة بيتراكم، وأول وجبة مجهولة بتقطع العدّ عن اللي بعدها", async () => {
  const { runningKcal } = await import("@/app/lib/afkar-app/meal-math");
  assert.deepEqual(runningKcal([v(300), v(600), v(450)]), [300, 900, 1350]);
  assert.deepEqual(runningKcal([]), []);
  // 🔴 وجبة بلا مجاميع: اللي بعدها `null` — مش رقم ناقص بيقرا «ضلّ أكتر».
  assert.deepEqual(runningKcal([v(300), undefined, v(450)]), [300, null, null]);
  assert.deepEqual(runningKcal([null, v(450)]), [null, null]);
});
