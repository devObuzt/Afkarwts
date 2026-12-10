import test from "node:test";
import assert from "node:assert/strict";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

/**
 * 🔴 **رمية من الناقل بنص الدفعة.**
 *
 * `roadfnSend` بتمسك جوّاتها، بس `shad1Send` لأ — فانقطاع شبكة كان
 * بيطيّر الحلقة كلها: باقي الشحنات ما بتنبعت، **والسطر المحجوز بيضل
 * `state='sent'`**. وبما إنّ الفهرس الفريد بيمسك `state <> 'failed'`،
 * الإعادة بتنقرا «انبعتت من قبل» وبتنشال بصمت — صندوق عمرو ما بيوصل
 * والشاشة بتقول إنه انبعت.
 *
 * 🔑 **وبعد ما انلفّت، ضل سؤال تاني: الحالة شو بتنكتب؟** أول تصليح
 * كتب «ما منعرف» على كل الشركات — وهاد غلط عند شدوان: بتتعرّف على
 * التكرار بنفس `order_id` (انفحص 07.12.2026)، فالإعادة آمنة ومثبتة،
 * وقفل الشحنة بيستدعي إنسان بلا سبب. القفل لرود فينيتي لحالها.
 */
async function formWithTwoTowns() {
  const { createForm, listFields, submitForm, setSubmissionState, listSubmissions } = await import(
    "@/app/lib/forms/store"
  );
  const { createGroup } = await import("@/app/lib/db");

  const group = createGroup(`توصيل ${Math.random()}`);
  const form = createForm({ name: "دفعة", groupId: group.id, fromTemplate: true });

  // سخنين = الشمال = شدوان · رهط = الجنوب = رود فينيتي.
  for (const town of ["سخنين", "رهط"]) {
    const values: Record<string, string> = {};
    for (const field of listFields(form.id)) {
      if (field.label.includes("الاسم الكامل")) values[String(field.id)] = `ريم ${town}`;
      else if (field.label.includes("البلد")) values[String(field.id)] = town;
      else if (field.label.includes("رقم الهاتف"))
        values[String(field.id)] = town === "رهط" ? "0526993229" : "0501234567";
      else if (field.label.includes("العنوان")) values[String(field.id)] = "شارع 5، بيت 3";
      else if (!field.required) continue;
      else if (field.options.length) values[String(field.id)] = field.options[field.options.length - 1];
      else values[String(field.id)] = "—";
    }
    const sent = submitForm(form.token, values, { requirePhoneCode: false });
    assert.equal(sent.ok, true, sent.ok ? "" : sent.error);
  }

  for (const row of listSubmissions({ formId: form.id })) {
    setSubmissionState(row.id, "added", null);
  }

  process.env.SHAD1_API_KEY = "shad1_test_x";
  process.env.ROADFN_USERNAME = "u";
  process.env.ROADFN_PASSWORD = "p";
  return form;
}

function reply(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

function stubFetch(handler: (url: string) => Response) {
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) =>
    handler(typeof input === "string" ? input : input instanceof URL ? input.href : input.url)) as typeof fetch;
  return () => {
    globalThis.fetch = real;
  };
}

/**
 * الدخول والمناطق بتعدّي، **وطلب الإنشاء هو اللي بينقطع** — عند
 * الشركتين.
 *
 * 🔑 هاي اللحظة الوحيدة اللي بتولّد «ما منعرف»، وبتفرّق عن انقطاع
 * قبل أي طلب إنشاء. التفرقة مش تفصيل: «ما منعرف» على فشل مبكّر
 * بتستدعي إنسان بلا سبب، والعكس بيعمل صندوقين.
 */
function breakCreateOnly() {
  return stubFetch((url) => {
    if (url.includes("/api/Login")) {
      return reply({ Token: "t", Role: "3", expires: new Date(Date.now() + 3600_000).toISOString() });
    }
    if (url.includes("/api/Business/Cities")) {
      return reply([{ Id: 1020, ArabicCityName: "رهط" }]);
    }
    if (url.includes("/api/Business/Areas")) {
      return reply([{ Id: 77, CityId: 1020, AreaName: "رهط" }]);
    }
    // طلب إنشاء عند أي شركة.
    throw new TypeError("fetch failed");
  });
}

async function sendUnderBrokenCreate(formId: number) {
  const { sendToCarriers } = await import("@/app/lib/delivery/send");
  const { roadfnAreas } = await import("@/app/lib/delivery/roadfn");
  const restore = breakCreateOnly();
  try {
    // المناطق مخزّنة بالذاكرة للعملية كلها — بتنجاب من جديد من القالب
    // عشان الفحص ما يتعلّق بترتيب الفحوصات.
    await roadfnAreas(true);
    return await sendToCarriers({ formId, carriers: ["shad1", "roadfn"], userId: null });
  } finally {
    restore();
  }
}

test("🔴 الرمية ما بتطيّر الدفعة — وكل شحنة بتاخد حالتها", async () => {
  const form = await formWithTwoTowns();
  const { getDb } = await import("@/app/lib/db");

  const outcomes = await sendUnderBrokenCreate(form.id);

  // الدفعة كمّلت: الشركتين رجّعوا نتيجة، ولا وحدة طارت.
  assert.equal(outcomes.length, 2, "الدفعة طارت بنص الطريق");

  const rows = getDb()
    .prepare(`SELECT provider, state, error, payload FROM delivery_sends WHERE form_id = ? ORDER BY provider`)
    .all(form.id) as Array<{ provider: string; state: string; error: string; payload: string }>;
  assert.equal(rows.length, 2, `انكتب ${rows.length} سطر بدل 2`);

  const byProvider = new Map(rows.map((row) => [row.provider, row]));

  // 🔑 شدوان بتتعرّف على التكرار → الإعادة آمنة → السطر بينفتح.
  assert.equal(byProvider.get("shad1")?.state, "failed", "شدوان انقفلت بلا داعي");
  // 🔴 رود فينيتي بلا حماية → ممكن تكون انعملت → بتضل مقفولة.
  assert.equal(byProvider.get("roadfn")?.state, "unknown", "رود فينيتي انفتحت للإعادة — وهاد صندوقين");

  for (const row of rows) {
    assert.ok(row.error.length > 0, `${row.provider} بلا نص خطأ`);
  }
  // 🔑 وحمولة رود فينيتي محفوظة: بلاها ما في إشي ينفحص فيه عندهم.
  assert.ok(byProvider.get("roadfn")?.payload.includes("afkar-"), "حمولة رود فينيتي ضاعت");
});

test("🔑 وبعدها الشاشة بتقول الصح: شدوان جاهزة للإعادة، ورود فينيتي معلّقة", async () => {
  const form = await formWithTwoTowns();
  const { deliveryPlan } = await import("@/app/lib/delivery/send");

  await sendUnderBrokenCreate(form.id);

  const plan = deliveryPlan(form.id)!;
  const shad1 = plan.carriers.find((one) => one.key === "shad1")!;
  const roadfn = plan.carriers.find((one) => one.key === "roadfn")!;

  // 🔴 هاد السطر هو كل الفرق: بلا اللفّة، الاتنين كانوا بيبيّنوا
  // «انبعتوا» وولا صندوق موجود.
  assert.equal(shad1.ready.length, 1, "شدوان لازم ترجع جاهزة للإعادة");
  assert.equal(shad1.unresolved.length, 0);
  assert.equal(roadfn.ready.length, 0, "رود فينيتي لازم تضل مقفولة");
  assert.equal(roadfn.unresolved.length, 1, "ولازم تبيّن معلّقة عشان حدا يفحصها");
});

test("🔴 والبلد بتنطابق بالعربي — جدول مناطق رود فينيتي عربي", async () => {
  // `planParcels` بتفضّل النقحرة العبرية للعرض والطباعة (السائق بيقرا
  // عبري)، ورود فينيتي بتطابق بالعربي. فلو المطابقة أخذت `town`،
  // **كل** شحنة مركز وجنوب وقدس وضفة بترجع «ما إلها منطقة» والنص
  // التاني من الدفعة بيوقف. مرق بالإرسال التجريبي لأنه بنى الطلبيات
  // بالإيد بأسماء عربية — وهاد بالضبط اللي الحلقة الكاملة بتكشفه.
  const form = await formWithTwoTowns();
  const { planParcels } = await import("@/app/lib/delivery/parcels");

  const parcel = planParcels(form.id)!.parcels.find((one) => one.carrier === "roadfn")!;
  assert.equal(parcel.town, "רהט", "النقحرة العبرية هي اللي بتنعرض");
  assert.equal(parcel.townArabic, "رهط", "والعربي لازم يضل محمول معها");

  const rows = await sendUnderBrokenCreate(form.id);
  const roadfn = rows.find((one) => one.carrier === "roadfn")!;
  // وصلت لطلب الإنشاء = المطابقة ظبطت. لو طابقت بالعبري، كانت
  // بترجع «ما إلها منطقة» قبل أي اتصال.
  assert.equal(roadfn.unknown.length, 1, `ما وصلت للإنشاء: ${JSON.stringify(roadfn.failed)}`);
});
