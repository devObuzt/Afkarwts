import test from "node:test";
import assert from "node:assert/strict";

import { jumpPlan } from "@/app/new/forms/[id]/report/row-jump";

/** بتنقّل السطر زي ما الشاشة بتنقّله، وبترجّع القائمة الجديدة. */
function move(list: string[], from: number, wanted: number) {
  const row = list[from];
  const plan = jumpPlan(list.length, from, wanted);
  const others = list.filter((_, index) => index !== from);
  const before = others[plan.beforeIndex];
  const out = [...others];
  if (before === undefined) {
    out.push(row);
  } else {
    out.splice(out.indexOf(before), 0, row);
  }
  return out;
}

test("🔴 أي سطر لأي رقم: بيوقف بالرقم المطلوب بالضبط — لفوق ولتحت", () => {
  const list = ["أ", "ب", "ج", "د", "ه", "و"];
  for (let from = 0; from < list.length; from += 1) {
    for (let wanted = 1; wanted <= list.length; wanted += 1) {
      const out = move(list, from, wanted);
      assert.equal(out.length, list.length, `طول القائمة تغيّر: ${from + 1}→${wanted}`);
      assert.equal(
        out.indexOf(list[from]) + 1,
        wanted,
        `السطر ${from + 1} طُلب يصير ${wanted} فصار ${out.indexOf(list[from]) + 1}`
      );
      assert.deepEqual([...out].sort(), [...list].sort(), "ضاع سطر أو تكرّر");
    }
  }
});

test("النزول لتحت هو اللي بيكشف الـoff-by-one", () => {
  // لو انحسب المحل على القائمة الكاملة، «ب» كان بيوقف 4 مش 5.
  assert.deepEqual(move(["أ", "ب", "ج", "د", "ه"], 1, 5), ["أ", "ج", "د", "ه", "ب"]);
  // والرفع لفوق بيزبط بالطريقتين — لهيك الغلط بيمرّق بالتجربة السريعة.
  assert.deepEqual(move(["أ", "ب", "ج", "د", "ه"], 4, 1), ["ه", "أ", "ب", "ج", "د"]);
});

test("الرقم المستحيل بينحصر بالجدول", () => {
  assert.equal(jumpPlan(10, 3, -5).target, 1);
  assert.equal(jumpPlan(10, 3, 999).target, 10);
  assert.equal(jumpPlan(10, 3, 2.7).target, 2);
});

test("🔴 خانة فاضية = ما في نقلة — لأنها بتقرا صفر مش NaN", () => {
  // `Number("")` بترجّع صفر، فـ«0» و«فاضي» ما بينفرقوا. الفاضي أكتر
  // احتمالاً، فالصفر ما بينقّل السطر لأول الجدول.
  assert.equal(Number(""), 0);
  assert.equal(jumpPlan(10, 3, 0).moved, false);
  assert.equal(jumpPlan(10, 3, 0).target, 4);
  assert.equal(jumpPlan(10, 3, Number.NaN).moved, false);
});
