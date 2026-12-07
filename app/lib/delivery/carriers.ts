import { REGION_LABEL, type Region } from "@/app/lib/forms/regions";

/**
 * مين بيوصّل لوين.
 *
 * 🔑 التقسيم من وسام نصّاً (07.12.2026):
 *
 *   «شركة شدوان بتشتغل للداخل ما عدا كل ما يتعلق بالمركز والجنوب.
 *    رود انفينيتي بتشتغل للضفة القدس المركز والجنوب.»
 *
 * 🔴 **القدس عند رود فينيتي، مش عند شدوان** — وهاد مكتوب هون عشان ما
 * حدا «يصلّحه». القدس داخل الخط الأخضر، فمين بيقرا «شدوان للداخل»
 * لحالها بيستنتج إنها إلها. وسام سمّى القدس لرود فينيتي **بالاسم**
 * بنفس الجملة، فالتسمية الصريحة بتسبق الاستنتاج.
 *
 * ⚠️ **بلد بلا منطقة ما بتنبعت لولا شركة.** `placeOf` بترجّع `null` لبلد
 * مش بـ`regions.ts`، وساعتها الصح إنها تنوقف وتنعرض بالشاشة — مش
 * تنحشر عند أقرب شركة. قياس 07.12 على دفعة Clean 13.12: عشرة من 44
 * كانوا هيك قبل ما تنضاف بلادهم.
 */

export type CarrierKey = "shad1" | "roadfn";

export const CARRIERS: Record<CarrierKey, { label: string; regions: Region[] }> = {
  shad1: { label: "شدوان", regions: ["north"] },
  roadfn: { label: "رود فينيتي", regions: ["center", "south", "jerusalem", "westbank"] }
};

export const CARRIER_ORDER: CarrierKey[] = ["shad1", "roadfn"];

export function isCarrierKey(value: string): value is CarrierKey {
  return value in CARRIERS;
}

/** الشركة اللي بتغطّي هاي المنطقة، أو `null` لما ما في منطقة. */
export function carrierFor(region: Region | null): CarrierKey | null {
  if (region === null) {
    return null;
  }
  return CARRIERS.shad1.regions.includes(region) ? "shad1" : "roadfn";
}

/** «الشمال» · «المركز، الجنوب، القدس، الضفة» — للشاشة. */
export function carrierRegions(key: CarrierKey) {
  return CARRIERS[key].regions.map((region) => REGION_LABEL[region]).join("، ");
}
