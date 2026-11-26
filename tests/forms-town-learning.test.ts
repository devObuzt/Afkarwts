import test from "node:test";
import assert from "node:assert/strict";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

const rows = (towns: string[]) => towns.map((city) => ({ city }));

test("بلاد متلمّة = مسار اتعدّل، فبينتعلّم", async () => {
  const { townSequence } = await import("@/app/lib/forms/town-order");
  const { normalizeTown } = await import("@/app/lib/forms/regions");
  assert.deepEqual(
    townSequence(rows(["طمرة", "طمرة", "سخنين", "سخنين", "عكا"])),
    ["طمرة", "سخنين", "عكا"].map(normalizeTown)
  );
});

test("🔴 البلد المشقوقة بتنشال من الدرس — وباقي المسار بينتعلّم", async () => {
  const { townSequence } = await import("@/app/lib/forms/town-order");
  const { normalizeTown } = await import("@/app/lib/forms/regions");
  // وحدة من عكا انسحبت لفوق لأنها بتيجي تاخد طلبها بالإيد. لو تعلّمنا
  // من هاي، عكا كلها بتنتقل لأول المسار كل دفعة جاية.
  const taught = townSequence(rows(["عكا", "طمرة", "طمرة", "سخنين", "عكا"]));
  assert.deepEqual(taught, ["طمرة", "سخنين"].map(normalizeTown));
  // الشرط اللي هاد الاختبار موجود لأجله: عكا ما بتنتعلّم بأي محل.
  assert.ok(!taught!.includes(normalizeTown("عكا")));
});

test("🔴 بلد وحدة مشقوقة ما بتلغي درس الستين", async () => {
  const { townSequence } = await import("@/app/lib/forms/town-order");
  const { normalizeTown } = await import("@/app/lib/forms/regions");
  // الشكل الحقيقي اللي قتل الآلة على استمارة كلين 15.11: «تل أبيب -
  // يافا» سطرين منها برّا كتلتها بنص قائمة من 143 سطر، فضاع درس 60 بلد.
  const taught = townSequence(rows(["طمرة", "طمرة", "سخنين", "تل أبيب", "عكا", "تل أبيب"]));
  assert.deepEqual(taught, ["طمرة", "سخنين", "عكا"].map(normalizeTown));
  assert.ok(!taught!.includes(normalizeTown("تل أبيب")));
});

test("الذيل اللي ما حدا رتّبه بينشال قبل الدرس", async () => {
  const { arrangedRows, townSequence } = await import("@/app/lib/forms/town-order");
  const { normalizeTown } = await import("@/app/lib/forms/regions");
  const list = [
    { city: "طمرة", sortOrder: 0 },
    { city: "سخنين", sortOrder: 1 },
    { city: "عكا", sortOrder: 2 },
    // وصلوا بعد آخر ترتيب — بلا محل، وبرّا كتل بلادهن.
    { city: "طمرة", sortOrder: null },
    { city: "سخنين", sortOrder: null }
  ];
  assert.equal(arrangedRows(list).length, 3);
  assert.deepEqual(
    townSequence(arrangedRows(list)),
    ["طمرة", "سخنين", "عكا"].map(normalizeTown)
  );
});

test("🔴 همزة بالآخر ما بتخلّي البلد تضيع من المسار", async () => {
  const { placeOf, normalizeTown } = await import("@/app/lib/forms/regions");
  // الزبونة كتبت «كوكب ابو الهيجاء» والملف فيه «كوكب أبو الهيجا» —
  // فرق همزة واحدة خلّاها تنزل آخر سطر بملف التوصيل (150 من 150).
  assert.equal(normalizeTown("كوكب ابو الهيجاء"), normalizeTown("كوكب أبو الهيجا"));
  const place = placeOf("كوكب ابو الهيجاء");
  assert.ok(place, "«كوكب ابو الهيجاء» لازم تلاقي محلها");
  assert.equal(place!.region, "north");
  assert.equal(place!.order, placeOf("كوكب أبو الهيجا")!.order);
  // وما بتدمج بلدين: جسر الزرقاء ضلّت هي.
  assert.equal(placeOf("جسر الزرقاء")!.order, placeOf("جسر الزرقا")!.order);
  assert.notEqual(placeOf("جسر الزرقاء")!.order, place!.order);
});

test("أقل من بلدين ما فيه مسار ينتعلّم", async () => {
  const { townSequence } = await import("@/app/lib/forms/town-order");
  assert.equal(townSequence(rows(["طمرة", "طمرة"])), null);
  assert.equal(townSequence(rows([])), null);
});

test("المتعلَّم بيسبق الملف بالترتيب الرسمي", async () => {
  const { officialOrder, normalizeTown } = await import("@/app/lib/forms/regions");
  const list = [
    { id: 1, city: "القدس" },
    { id: 2, city: "طمرة" },
    { id: 3, city: "رهط" }
  ];

  // بلا تعلّم: شمال ← جنوب ← قدس.
  assert.deepEqual(officialOrder(list).ids, [2, 3, 1]);

  // بعد ما اتعلّم إنّ القدس أول المسار.
  const learned = new Map([
    [normalizeTown("القدس"), 0],
    [normalizeTown("رهط"), 1],
    [normalizeTown("طمرة"), 2]
  ]);
  assert.deepEqual(officialOrder(list, learned).ids, [1, 3, 2]);
});

test("بلد ما انتعلّمت بتضل تاخد محلها من الملف", async () => {
  const { officialOrder, normalizeTown } = await import("@/app/lib/forms/regions");
  const list = [
    { id: 1, city: "طمرة" },
    { id: 2, city: "القدس" }
  ];
  // القدس بس انتعلّمت، وطمرة بتضل على جغرافيتها — والمتعلَّم بيسبق.
  const learned = new Map([[normalizeTown("القدس"), 0]]);
  assert.deepEqual(officialOrder(list, learned).ids, [2, 1]);
});

test("الحفظ بيرجّع كم بلد غيّرت محلها، وصفر لما يكون نفس الإشي", async () => {
  const { saveTownOrder, loadTownOrder, forgetTownOrder } = await import("@/app/lib/forms/town-order");
  forgetTownOrder();
  assert.equal(saveTownOrder(["a", "b", "c"]), 3);
  assert.equal(saveTownOrder(["a", "b", "c"]), 0);
  assert.equal(saveTownOrder(["b", "a", "c"]), 2);
  assert.equal(loadTownOrder().get("b"), 0);
  forgetTownOrder();
  assert.equal(loadTownOrder().size, 0);
});
