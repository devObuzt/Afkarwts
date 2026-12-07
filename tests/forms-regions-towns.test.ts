import { strict as assert } from "node:assert";
import test from "node:test";
import { placeOf, REGION_ORDER, TOWNS, normalizeTown } from "../app/lib/forms/regions";

/**
 * البلاد اللي كانت ناقصة — واللي غيابها كان بيوقف الإرسال.
 *
 * 🔑 قياس على دفعة Clean 13.12 الحقيقية (44 منتسبة، 07.12.2026):
 * **عشرة من 44 (23%) كانوا ببلاد مش بالقائمة** فـ`placeOf` بترجّع
 * `null`، يعني ولا شركة توصيل إلها طريق إلهم — بينزلوا بآخر ملف
 * الوورد وبيتأخّروا، ومع الإرسال الآلي بينوقفوا كلياً. بعد الإضافة
 * التقسيم صار 22 شمال (شدوان) و22 للباقي (رود فينيتي) وصفر بلا منطقة.
 *
 * الاختبار بيقفل المنطقة لكل وحدة: الغلط هون مش غلط ترتيب بورقة —
 * بلد بمنطقة غلط بتنبعت لشركة ما بتقدر توصلها.
 */
const ADDED: Array<[string, string]> = [
  ["يركا", "north"],
  ["شيخ دنون", "north"],
  ["كرمئيل", "north"],
  ["المشهد", "north"],
  ["دبورية", "north"],
  ["عسفيا", "north"],
  ["جلجولية", "center"],
  ["رحوفوت", "center"],
  ["حورة", "south"],
  ["جنين", "westbank"]
];

test("كل بلد انضافت إلها منطقة، بالعربي وبالعبري", () => {
  for (const [name, region] of ADDED) {
    const byArabic = placeOf(name);
    assert.ok(byArabic, `${name} بلا منطقة`);
    assert.equal(byArabic.region, region, `${name} بالمنطقة الغلط`);

    // الاسم العبري هو اللي بيوصل لشركة التوصيل بملف الوورد، فلازم
    // يلاقي نفس المنطقة — وإلا نفس البلد بتنقسم على شركتين.
    const town = TOWNS.find((candidate) => candidate.name === name);
    assert.ok(town, `${name} مش بالقائمة`);
    for (const alias of town.aliases ?? []) {
      const byAlias = placeOf(alias);
      assert.ok(byAlias, `${alias} بلا منطقة`);
      assert.equal(byAlias.region, region, `${alias} بالمنطقة الغلط`);
    }
  }
});

test("🔴 جنين أول الضفة — هي أشملها، والمسار بينزل منها", () => {
  const jenin = TOWNS.findIndex((town) => town.name === "جنين");
  const tulkarm = TOWNS.findIndex((town) => town.name === "طولكرم");
  assert.ok(jenin >= 0 && tulkarm >= 0);
  assert.ok(jenin < tulkarm, "جنين لازم تسبق طولكرم بترتيب المسار");
});

test("🔴 ولا بلدين مختلفتين بتتضاربوا بعد التسوية", () => {
  // التسوية بتشيل الهمزات والشحطات و«ال» — فبلد جديدة بتقدر تلحس اسم
  // بلد **تانية** بلا ما يبيّن، وساعتها وحدة منهن بتروح لشركة غلط.
  //
  // صيغتين لنفس البلد بتتسوّى لنفس المفتاح وهاد مقصود («סח'נין» و
  // «סחנין»)، فالفحص على البلاد المختلفة وبس.
  const seen = new Map<string, string>();
  for (const town of TOWNS) {
    for (const name of [town.name, ...(town.aliases ?? [])]) {
      const key = normalizeTown(name);
      const owner = seen.get(key);
      if (owner !== undefined && owner !== town.name) {
        assert.fail(`«${name}» تبع ${town.name} بتتضارب مع بلد تانية: ${owner}`);
      }
      seen.set(key, town.name);
    }
  }
});

test("كل منطقة بالقائمة إلها بلاد", () => {
  for (const region of REGION_ORDER) {
    assert.ok(
      TOWNS.some((town) => town.region === region),
      `${region} بلا ولا بلد`
    );
  }
});
