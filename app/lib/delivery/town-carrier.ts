import { getDb } from "@/app/lib/db";
import { normalizeTown, placeOf } from "@/app/lib/forms/regions";
import { carrierFor, isCarrierKey, type CarrierKey } from "./carriers";

/**
 * مين بيوصّل لهاي البلد.
 *
 * طبقتين، بهاد الترتيب:
 *
 *   1. **اللي حدّده وسام بإيده** (`town_carriers`) — بيسبق كل إشي.
 *   2. جدول المناطق (`regions.ts`) ← `carrierFor`.
 *
 * وإذا ولا وحدة عرفت، بترجّع `null` — **وهاي مش حالة فشل، هاي سؤال
 * مفتوح**. البلد بتظهر فاضية بتقرير الاستمارات ووسام بيختار، والطلبية
 * بتضل موقوفة لحد ما يختار.
 *
 * 🔴 **القرار على البلد مش على التسجيل.** «عارة لشدوان» حقيقة بتنطبق
 * على كل اللي سجّلوا منها وكل اللي جايين؛ قرار على صفّ واحد كان بدّه
 * يتكرّر كل دفعة.
 */
export function carrierOverrides() {
  const rows = getDb().prepare("SELECT town, carrier FROM town_carriers").all() as Array<{
    town: string;
    carrier: string;
  }>;
  const map = new Map<string, CarrierKey>();
  for (const row of rows) {
    if (isCarrierKey(row.carrier)) {
      map.set(row.town, row.carrier);
    }
  }
  return map;
}

/** الشركة لهاي البلد: المحدّد بالإيد، وإلا جدول المناطق، وإلا `null`. */
export function carrierOfTown(
  names: Array<string | null | undefined>,
  overrides?: Map<string, CarrierKey>
): CarrierKey | null {
  const picked = overrides ?? carrierOverrides();
  for (const name of names) {
    if (!name) {
      continue;
    }
    const hit = picked.get(normalizeTown(name));
    if (hit) {
      return hit;
    }
  }
  return carrierFor(placeOf(...names)?.region ?? null);
}

/**
 * احفظ قرار وسام لهاي البلد. `null` بيشيل القرار وبيرجّعها لجدول
 * المناطق — مش بيخلّيها فاضية، لأن «ما قرّرت» و«قرّرت إنها بلا شركة»
 * مش نفس الإشي، والتانية ما إلها معنى: كل بلد لازم حدا يوصّلها.
 */
export function setTownCarrier(town: string, carrier: CarrierKey | null, by = "") {
  const key = normalizeTown(town);
  if (!key) {
    return { ok: false as const, error: "بلا بلد — ما في إشي ينتحفظ عليه." };
  }

  const db = getDb();
  if (carrier === null) {
    db.prepare("DELETE FROM town_carriers WHERE town = ?").run(key);
    return { ok: true as const, carrier: carrierOfTown([town]) };
  }

  db.prepare(
    `INSERT INTO town_carriers (town, carrier, label, updated_by, updated_at)
          VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT (town)
       DO UPDATE SET carrier = excluded.carrier, updated_by = excluded.updated_by,
                     updated_at = CURRENT_TIMESTAMP`
  ).run(key, carrier, town.trim(), by);
  return { ok: true as const, carrier };
}
