import test from "node:test";
import assert from "node:assert/strict";
import { roadfnAreaTown, roadfnMatch, roadfnPhone } from "../app/lib/delivery/roadfn.ts";
import { normalizeTown } from "../app/lib/forms/regions.ts";

/**
 * 🔑 **الأرقام والأسماء هون منسوخة من ردود رود فينيتي الحقيقية**
 * (حساب «كلين» `004266`، 09.12.2026) — مش مخترعة. كل حالة منهن كانت
 * عطل فعلي انكشف بالقياس، مش احتمال نظري.
 */

const AREAS = [
  { id: 7, cityId: 1004, name: "جنين-جنين  /الرجاء كتابة عنوان واضح ", town: "جنين" },
  { id: 17, cityId: 1004, name: "جنين-الطيبه / جنين ", town: "طيبه" },
  { id: 685, cityId: 1, name: "رام الله-\t الطيبة", town: "طيبه" },
  { id: 737, cityId: 1014, name: "مناطق الداخل -طيبة المثلث/ 22", town: "طيبه المثلث" },
  { id: 189, cityId: 1014, name: "مناطق الداخل -طيرة المثلث /6", town: "طيره المثلث" },
  { id: 341, cityId: 1014, name: "مناطق الداخل -جلجوليا/2", town: "جلجوليا" },
  { id: 373, cityId: 1014, name: "مناطق الداخل -رهط / 19👌👌", town: "رهط" },
  { id: 137, cityId: 1008, name: "قلقيلية-وسط البلد /قلقيلية", town: "وسط البلد" },
  { id: 893, cityId: 1007, name: "نابلس-وسط البلد(دوار الحسين) نابلس", town: "وسط البلد دوار الحسين نابلس" },
  { id: 633, cityId: 1, name: "رام الله-رام الله البلد /الرجاء ادخال عنوان تفصيلي واضح", town: "رام الله البلد" },
  { id: 849, cityId: 1011, name: "القدس-القدس", town: "قدس" }
].map((area) => ({ ...area, town: normalizeTown(area.town) }));

test("اسم البلد بينطلّع من اسم المنطقة المزحوم", () => {
  assert.equal(roadfnAreaTown("جنين-كفرذان / جنين ", "جنين"), normalizeTown("كفرذان"));
  assert.equal(roadfnAreaTown("مناطق الداخل -رهط / 19👌👌", "مناطق الداخل"), normalizeTown("رهط"));
  assert.equal(roadfnAreaTown("ضواحي القدس-\t الجديرة", "ضواحي القدس"), normalizeTown("الجديرة"));
  assert.equal(
    roadfnAreaTown("أبو غوش وضواحيها -عين رافه/ التوصيل 3 ايام ", "أبو غوش وضواحيها"),
    normalizeTown("عين رافه")
  );
});

test("🔴 طيبة المثلث ما بتروح على طيبة جنين", () => {
  // بلا حصر المدن، «الطيبة» بتطابق جنين#17 أو رام الله#685 — والاتنين
  // بالضفة، يعني منتسبة بالمثلث بينوصلها سائق على معبر.
  const area = roadfnMatch(AREAS, "الطيبة", "center");
  assert.equal(area?.id, 737);
});

test("🔴 بلد الضفة ما بتطابق منطقة جوّا الخط", () => {
  assert.equal(roadfnMatch(AREAS, "الطيبة", "westbank")?.cityId, 1004);
  // رهط بالداخل — ما بتطابق ولا منطقة ضفة.
  assert.equal(roadfnMatch(AREAS, "رهط", "westbank"), null);
});

test("🔴 تلميح غامض بيوقف الطلبية بدل ما يخمّن", () => {
  // «وسط البلد» حي موجود بتسع مدن ضفة. التلميح لنابلس مقيّد باسم
  // المدينة، فبيطابق وحدة وبس.
  assert.equal(roadfnMatch(AREAS, "نابلس", "westbank")?.id, 893);
  assert.equal(roadfnMatch(AREAS, "رام الله", "westbank")?.id, 633);
});

test("بلد بلا منطقة بترجّع null — ما بتاخد أقرب وحدة", () => {
  assert.equal(roadfnMatch(AREAS, "رحوفوت", "center"), null);
  assert.equal(roadfnMatch(AREAS, "بلد مخترعة", "south"), null);
});

test("🔴 التلفون بينزل لعشر خانات بالضبط", () => {
  assert.equal(roadfnPhone("+972-54-584-9940"), "0545849940");
  assert.equal(roadfnPhone("0545849940"), "0545849940");
  assert.equal(roadfnPhone("972545849940"), "0545849940");
  // الضفة: مفتاحها بينشال وبينحط صفر محلّه، وإلا بترجع 400 منهم.
  assert.equal(roadfnPhone("+970594183188"), "0594183188");
  assert.equal(roadfnPhone("٠٥٤٥٨٤٩٩٤٠"), "0545849940");
  // قصير أو طويل = فاضي، فبتنوقف قبل الاتصال.
  assert.equal(roadfnPhone("054584994"), "");
  assert.equal(roadfnPhone("05458499401"), "");
  assert.equal(roadfnPhone(""), "");
});
