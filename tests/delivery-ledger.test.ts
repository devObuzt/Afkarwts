import test from "node:test";
import assert from "node:assert/strict";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

/**
 * 🔴 السجل هو الحارس الوحيد عند رود فينيتي.
 *
 * شدوان بتتعرّف على التكرار لحالها (انفحص على بيئتهم 07.12.2026: نفس
 * `order_id` ردّت نفس `package_id` و`duplicate: true`). رود فينيتي
 * **ما إلها أي حماية** — كل استدعاء بيعمل شحنة جديدة. فلو الفهرس هون
 * انكسر، كبستين بتعني صندوقين لنفس المرأة وفاتورة مضاعفة.
 */

test("🔴 ولا طلبية بتنبعت مرتين بنجاح لنفس الشركة", async () => {
  const { getDb } = await import("@/app/lib/db");
  const db = getDb();

  const insert = () =>
    db
      .prepare(
        `INSERT INTO delivery_sends (form_id, submission_id, provider, order_id, state)
         VALUES (11, 436, 'roadfn', 'afkar-11-436', 'sent')`
      )
      .run();

  insert();
  assert.throws(insert, /UNIQUE|constraint/i, "التانية لازم تنرفض عند القاعدة");
});

test("نفس الطلبية بتنبعت لشركتين مختلفتين — الفهرس على الشركة كمان", async () => {
  const { getDb } = await import("@/app/lib/db");
  const db = getDb();
  // ما بيصير عملياً (كل منطقة لشركة وحدة) بس الفهرس لازم يكون مركّب
  // صح: لو كان على `order_id` لحالو، نقل بلد من شركة لشركة بينقفل.
  db.prepare(
    `INSERT INTO delivery_sends (form_id, submission_id, provider, order_id, state)
     VALUES (11, 500, 'shad1', 'afkar-11-500', 'sent')`
  ).run();
  db.prepare(
    `INSERT INTO delivery_sends (form_id, submission_id, provider, order_id, state)
     VALUES (11, 500, 'roadfn', 'afkar-11-500', 'sent')`
  ).run();

  const rows = db
    .prepare(`SELECT provider FROM delivery_sends WHERE order_id = 'afkar-11-500' ORDER BY provider`)
    .all() as Array<{ provider: string }>;
  assert.deepEqual(rows.map((row) => row.provider), ["roadfn", "shad1"]);
});

/**
 * 🔴 **الفحص اللي كان ناقص لحد 07.12.2026.**
 *
 * المفتاح التجريبي شغّال عنا هلق والحقيقي (`shad1_live_`) بيوصل بعد
 * ما شدوان تراجع الحساب. فلو السجل ما بيفرّق بين البيئتين: وسام
 * بيبعت الدفعة على التجريبي، بعدين منبدّل للمفتاح الحقيقي، وبيكبس
 * «ابعتي» — والفهرس بيرفض كل طلبية وبتطلعله «انبعتوا من قبل» وولا
 * صندوق بيوصل. والعطل بينكشف **يوم التوصيل**.
 */
test("🔴 إرسال تجريبي ما بيقفل الإرسال الحقيقي", async () => {
  const { getDb } = await import("@/app/lib/db");
  const db = getDb();

  const send = (env: string) =>
    db
      .prepare(
        `INSERT INTO delivery_sends (form_id, submission_id, provider, order_id, state, env)
         VALUES (11, 777, 'shad1', 'afkar-11-777', 'sent', ?)`
      )
      .run(env);

  send("test");
  send("live");

  const rows = db
    .prepare(`SELECT env FROM delivery_sends WHERE order_id = 'afkar-11-777' ORDER BY env`)
    .all() as Array<{ env: string }>;
  assert.deepEqual(rows.map((row) => row.env), ["live", "test"]);

  // وبنفس البيئة بيضل مقفول.
  assert.throws(() => send("live"), /UNIQUE|constraint/i, "التكرار بنفس البيئة لازم ينرفض");
});

test("🔑 اللي فشل بيقدر ينعاد — الفهرس جزئي على الناجح وبس", async () => {
  const { getDb } = await import("@/app/lib/db");
  const db = getDb();

  // فشلت مرتين (شبكة متعثّرة)، وبعدها نجحت.
  for (const _ of [1, 2]) {
    db.prepare(
      `INSERT INTO delivery_sends (form_id, submission_id, provider, order_id, state, error)
       VALUES (11, 601, 'roadfn', 'afkar-11-601', 'failed', 'انقطاع')`
    ).run();
  }
  db.prepare(
    `INSERT INTO delivery_sends (form_id, submission_id, provider, order_id, state)
     VALUES (11, 601, 'roadfn', 'afkar-11-601', 'sent')`
  ).run();

  const sent = db
    .prepare(`SELECT COUNT(*) AS n FROM delivery_sends WHERE order_id = 'afkar-11-601' AND state = 'sent'`)
    .get() as { n: number };
  const failed = db
    .prepare(`SELECT COUNT(*) AS n FROM delivery_sends WHERE order_id = 'afkar-11-601' AND state = 'failed'`)
    .get() as { n: number };

  assert.equal(sent.n, 1, "ناجحة وحدة وبس");
  assert.equal(failed.n, 2, "والفشل محفوظ كلّه — عشان نعرف شو صار");
});

test("الحجز بينكتب قبل الاتصال، فالتضارب بينكسر عند القاعدة مش عند الشركة", async () => {
  const { getDb } = await import("@/app/lib/db");
  const db = getDb();

  // جلستين بتحاولوا نفس الشحنة بنفس اللحظة: الأولى بتحجز، والتانية
  // بتوقع هون — قبل ما تفتح ولا اتصال.
  db.prepare(
    `INSERT INTO delivery_sends (form_id, submission_id, provider, order_id, state)
     VALUES (11, 700, 'roadfn', 'afkar-11-700', 'sent')`
  ).run();

  let blocked = false;
  try {
    db.prepare(
      `INSERT INTO delivery_sends (form_id, submission_id, provider, order_id, state)
       VALUES (11, 700, 'roadfn', 'afkar-11-700', 'sent')`
    ).run();
  } catch {
    blocked = true;
  }
  assert.equal(blocked, true);
});

test("🔴 «ما منعرف» بتقفل الإعادة زي «انبعتت» بالضبط", async () => {
  const { getDb } = await import("@/app/lib/db");
  const db = getDb();

  // مهلة عند رود فينيتي: الشحنة ممكن تكون انعملت والرد ضاع. وما
  // إلهم حماية تكرار — فإعادة الإرسال بتعمل صندوق تاني.
  db.prepare(
    `INSERT INTO delivery_sends (form_id, submission_id, provider, order_id, state, error)
     VALUES (11, 900, 'roadfn', 'afkar-11-900', 'unknown', 'انقطاع بالاتصال')`
  ).run();

  assert.throws(
    () =>
      db
        .prepare(
          `INSERT INTO delivery_sends (form_id, submission_id, provider, order_id, state)
           VALUES (11, 900, 'roadfn', 'afkar-11-900', 'sent')`
        )
        .run(),
    /UNIQUE|constraint/i,
    "لازم تنرفض — هاد الفرق بين صندوق وصندوقين"
  );
});

test("🔑 رود فينيتي: المهلة «ما منعرف» بينما الرفض 4xx «أكيد لأ»", async () => {
  // الفرق مش أكاديمي: الأول بيقفل والتاني بيفتح. وهو مبني على إنّ
  // رود فينيتي ما بتتعرّف على التكرار، فالإعادة العميا بتكلّف صندوق.
  const { roadfnSend } = await import("@/app/lib/delivery/roadfn");
  const parcel = {
    submissionId: 1,
    orderId: "afkar-test-1",
    name: "טסט",
    phone: "0545849940",
    town: "بلد مش موجودة عندهم",
    address: "شارع 1",
    notes: "",
    region: "center" as const,
    carrier: "roadfn" as const,
    problems: []
  };

  // بلا اعتمادات: بيفشل على جلب المناطق — وولا طلب إنشاء انفتح، فأكيد
  // ما انعملت.
  const result = await roadfnSend(parcel);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.created, "no", "فشل قبل أي إنشاء لازم يفتح الإعادة");
  }
});

test("شركة مش معروفة ما بتنكتب بالسجل", async () => {
  const { getDb } = await import("@/app/lib/db");
  const db = getDb();
  assert.throws(
    () =>
      db
        .prepare(
          `INSERT INTO delivery_sends (form_id, submission_id, provider, order_id, state)
           VALUES (11, 800, 'whoever', 'afkar-11-800', 'sent')`
        )
        .run(),
    /constraint/i
  );
});
