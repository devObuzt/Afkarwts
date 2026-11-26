import { getDb } from "../db";
import { normalizeTown } from "./regions";

/**
 * مسار التوصيل بيتعلّم من ترتيب الإيد.
 *
 * الترتيب الرسمي بالملف تخمين مبني على الجغرافيا. اللي بيعرف المسار
 * فعلاً هو اللي بيسوق فيه — فلما يسحب السطور ويرتّبهن، هاد تصحيح
 * للمسار، ومنيح إنه ينتعلّم بدل ما ينعاد كل دفعة.
 *
 * 🔴 **بس مش كل سحبة تصحيح مسار.** لما تنسحب وحدة لفوق القائمة لأنها
 * بتيجي تاخد طلبها بالإيد، هاي استثناء لشخص — ولو تعلّمنا منها بنكون
 * نقلنا **بلدها كلها** لأول المسار، وبينعاد الغلط كل دفعة جاية بلا
 * ما يلاحظ حدا.
 *
 * فالبلد اللي **سطورها متلمّة** بتنتعلّم، والبلد اللي **انشقّت** — سطر
 * منها طلع برّا كتلتها — بتنشال من الدرس وبس هي. هاد توقيع «استثناء
 * لشخص» على بلدها، وما بيقول إشي عن باقي المسار.
 *
 * 🔴 **وكانت البلد المشقوقة تلغي الدرس كلّه** (`return null`) — فبلد
 * وحدة بتكفي تطفّي الآلة. قياس على استمارة كلين 15.11: **143 سطر
 * مرتّبة بالإيد · 60 بلد · وجدول `town_order` فاضي صفر سطر**، والسبب
 * **بلد وحدة**: «تل أبيب - يافا» سطرين منها بسطر 105 و106 برّا كتلتها.
 * تسعة وخمسين بلد رتّبهن وسام بإيده ما انتعلّمت ولا وحدة منهن بسببها.
 *
 * أسا المشقوقة بتنشال لحالها والباقي بينتعلّم — 59 بلد على نفس الداتا.
 */

export type Placed = { city: string; hebrewCity?: string };

/** مفتاح البلد اللي منخزّن فيه — نفس تسوية `regions`. */
export function townKey(row: Placed) {
  return normalizeTown(row.city || row.hebrewCity || "");
}

/**
 * تسلسل البلاد من ترتيب جاهز، أو `null` لما يكون في بلد مشقوقة.
 *
 * بترجع `null` كمان لما يكون في أقل من بلدين: ما في مسار ينتعلّم.
 */
export function townSequence(rows: Placed[]) {
  const seen: string[] = [];
  const closed = new Set<string>();
  const split = new Set<string>();
  let last = "";

  for (const row of rows) {
    const key = townKey(row);
    if (!key) {
      continue;
    }
    if (key === last) {
      continue;
    }
    if (closed.has(key)) {
      // رجعت بلد بعد ما خلصت كتلتها: هاي البلد لحالها مش متلمّة.
      split.add(key);
      continue;
    }
    if (last) {
      closed.add(last);
    }
    seen.push(key);
    last = key;
  }

  // المشقوقة بتنشال بكتلتها الأولى كمان — إحنا ما بنعرف أي كتلة هي
  // المسار وأي وحدة الاستثناء، فما منعلّم عنها ولا إشي.
  const taught = seen.filter((town) => !split.has(town));
  return taught.length >= 2 ? taught : null;
}

/**
 * السطور اللي حدا رتّبها فعلاً — الذيل اللي وصل بعدين مش مسار.
 *
 * `submissionsForOrdering` بترجّع المرتّبين أولاً وبعدين اللي بلا
 * ترتيب، فأول سطر بلا `sortOrder` هو بداية الذيل.
 *
 * ⚠️ حرس احتياطي: المرفوضين مفلترين أصلاً من `submissionsForOrdering`،
 * فاليوم الذيل فاضي عملياً. بس رد **مقبول** بيوصل بعد آخر سحبة بينزل
 * آخر القائمة بلا محل — وهاد سطر ما حدا قرّر محلّه، فما بيدخل بالدرس.
 */
export function arrangedRows<T extends { sortOrder?: number | null }>(rows: T[]) {
  const tail = rows.findIndex((row) => row.sortOrder === null || row.sortOrder === undefined);
  return tail === -1 ? rows : rows.slice(0, tail);
}

export function migrateTownOrder() {
  getDb().exec(`
    CREATE TABLE IF NOT EXISTS town_order (
      town TEXT PRIMARY KEY,
      position INTEGER NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

/** ترتيب البلاد المتعلَّم: مفتاح البلد ← موقعه. فاضي = ما تعلّمنا إشي بعد. */
export function loadTownOrder() {
  migrateTownOrder();
  const rows = getDb().prepare("SELECT town, position FROM town_order").all() as Array<{
    town: string;
    position: number;
  }>;
  return new Map(rows.map((row) => [row.town, row.position]));
}

/**
 * بتكتب التسلسل المتعلَّم. بترجع عدد البلاد اللي تغيّر محلها — صفر
 * معناها الترتيب اليدوي طابق المتعلَّم، فما في جديد ينتوثّق.
 */
export function saveTownOrder(sequence: string[]) {
  migrateTownOrder();
  const before = loadTownOrder();
  const db = getDb();

  let changed = 0;
  db.exec("BEGIN");
  try {
    const write = db.prepare(
      `INSERT INTO town_order (town, position, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT (town) DO UPDATE SET position = excluded.position, updated_at = CURRENT_TIMESTAMP`
    );
    sequence.forEach((town, index) => {
      if (before.get(town) !== index) {
        changed += 1;
      }
      write.run(town, index);
    });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return changed;
}

/** بتشيل كل اللي انتعلّم، فيرجع الترتيب الرسمي لملف `regions` لحاله. */
export function forgetTownOrder() {
  migrateTownOrder();
  getDb().prepare("DELETE FROM town_order").run();
}
