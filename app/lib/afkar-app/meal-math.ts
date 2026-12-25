/**
 * What the screens show while Afkar builds a meal or a menu — the same arithmetic the app does
 * (grams × qty × per100 / 100, kcal whole, the rest to one decimal), so the numbers agree.
 * Anything that can't be counted (a food that's gone, an empty or zero quantity) counts as nothing.
 */
import { parseAmount, weighInDays, type AppFood, type Values } from "./nutrition";

export { weighInDays };
export type { Values };

const one = (x: number) => Math.round(x * 10) / 10;
const ZERO: Values = { kcal: 0, protein: 0, carb: 0, fat: 0 };

export function rowValues(food: AppFood | undefined, portionId: string, qty: string | number): Values | null {
  const portion = food?.portions.find((p) => p.id === portionId);
  const n = typeof qty === "number" ? qty : parseAmount(qty);
  if (!food || !portion || n === null || !(n > 0)) return null;
  const f = (portion.grams * n) / 100;
  const v = food.per100;
  return { kcal: Math.round(v.kcal * f), protein: one(v.protein * f), carb: one(v.carb * f), fat: one(v.fat * f) };
}

export function sumValues(list: Array<Values | null | undefined>): Values {
  const s = { ...ZERO };
  for (const v of list) {
    if (!v) continue;
    s.kcal += v.kcal; s.protein += v.protein; s.carb += v.carb; s.fat += v.fat;
  }
  return { kcal: Math.round(s.kcal), protein: one(s.protein), carb: one(s.carb), fat: one(s.fat) };
}

export function mealTotals(rows: Array<{ food_id: string; portion_id: string; qty: string | number }>, foods: Map<string, AppFood>): Values {
  return sumValues(rows.map((r) => rowValues(foods.get(r.food_id), r.portion_id, r.qty)));
}

/**
 * ما ضلّ للهدف: `left` موجب يعني ناقص وسالب يعني زيادة، و`share` نسبة
 * الشريط **مقصوصة على 100** — تجاوز الهدف بيبيّن بلون مش بشريط أطول.
 *
 * بيتقرّب لمنزلة وحدة زي باقي الحساب هون، عشان «ضلّ 0.30000000000000004».
 */
export function gapTo(value: number, goal: number) {
  const left = Math.round((goal - value) * 10) / 10;
  return { left, over: left < 0, share: goal > 0 ? Math.max(0, Math.min(100, (value / goal) * 100)) : 0 };
}

/**
 * المجموع بعد كل وجبة بالترتيب — «قد إيش وصلنا» وهي عم تبني التفريط.
 *
 * 🔴 **أول وجبة مجاميعها مش معروفة بتقطع العدّ** (كل اللي بعدها `null`):
 * رقم بينحسب وفيه وجبة ناقصة بيقرا أقلّ من الحقيقة، وعلى أساسه بتزيد
 * أكل — وهاد أسوأ من «مش متوفّر».
 */
export function runningKcal(list: Array<Values | null | undefined>): Array<number | null> {
  const out: Array<number | null> = [];
  let run = 0;
  let lost = false;
  for (const v of list) {
    if (!v) lost = true;
    run += v?.kcal ?? 0;
    out.push(lost ? null : Math.round(run));
  }
  return out;
}

/** Share of calories from each macro (×4 · ×4 · ×9) as whole percents adding to 100; null with nothing to split. */
export function macroSplit(v: Values): { protein: number; carb: number; fat: number } | null {
  const parts = { protein: v.protein * 4, carb: v.carb * 4, fat: v.fat * 9 };
  const total = parts.protein + parts.carb + parts.fat;
  if (!(total > 0)) return null;
  const keys = ["protein", "carb", "fat"] as const;
  const raw = keys.map((k) => (parts[k] / total) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (left <= 0) break; out[i]! += 1; left -= 1; }
  return { protein: out[0]!, carb: out[1]!, fat: out[2]! };
}

/** The spacing back from stored days, only when they are exactly "day 1, then every X" with at least three of them;
 *  two days (the old «1, 7» = [0, 6]) are a hand-typed list, and reading it as "every 6" would change it on the next save. */
export function weighInEvery(days: number[], length: number): number | null {
  if (days.length < 3 || days[0] !== 0) return null;
  const every = days[1]!;
  if (!(every > 0)) return null;
  const want = weighInDays(every, length);
  return want.length === days.length && want.every((d, i) => d === days[i]) ? every : null;
}
