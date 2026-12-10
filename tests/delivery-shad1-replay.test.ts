import test from "node:test";
import assert from "node:assert/strict";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

/**
 * إعادة بثّ الإشعارات **الحقيقية** اللي بعتتها شدوان 10.12.2026
 * على الأربع طلبيات التجريبية — منسوخة حرفياً من `delivery_events`
 * بالإنتاج، بلا ما تنلمس.
 *
 * 🔑 **الفرق عن `delivery-inbound`: هديك بتفحص المنطق بحمولة
 * منّا، وهاي بتفحص الحمولة منهن.** الاتنين لازمين — المنطق بيقدر
 * يكون سليم وشكل الحمولة يكون غير اللي توقّعناه، وهاد بينكشف يوم
 * التوصيل. هون `note: null` و`package_id` نص و`sequence` من 2
 * (مش 1) — كلهن تفاصيل منهن مش من دليلهن.
 */
const REAL_EVENTS = [
  "{\"id\":\"evt_1796821378178345_2_picked_up\",\"type\":\"package.status_changed\",\"created_at\":\"2026-12-10T14:03:23.107Z\",\"data\":{\"order_id\":\"afkar-test-20261209-1\",\"package_id\":\"1796821378178345\",\"status\":\"picked_up\",\"previous_status\":\"waiting\",\"note\":null,\"changed_at\":\"2026-12-10T14:03:18.351Z\",\"sequence\":2}}",
  "{\"id\":\"evt_1796821379276437_2_picked_up\",\"type\":\"package.status_changed\",\"created_at\":\"2026-12-10T14:03:28.649Z\",\"data\":{\"order_id\":\"afkar-test-20261209-2\",\"package_id\":\"1796821379276437\",\"status\":\"picked_up\",\"previous_status\":\"waiting\",\"note\":null,\"changed_at\":\"2026-12-10T14:03:27.074Z\",\"sequence\":2}}",
  "{\"id\":\"evt_1796821379276437_3_on_the_way\",\"type\":\"package.status_changed\",\"created_at\":\"2026-12-10T14:03:30.928Z\",\"data\":{\"order_id\":\"afkar-test-20261209-2\",\"package_id\":\"1796821379276437\",\"status\":\"on_the_way\",\"previous_status\":\"picked_up\",\"note\":null,\"changed_at\":\"2026-12-10T14:03:29.453Z\",\"sequence\":3}}",
  "{\"id\":\"evt_1796821380987116_2_picked_up\",\"type\":\"package.status_changed\",\"created_at\":\"2026-12-10T14:03:34.691Z\",\"data\":{\"order_id\":\"afkar-test-20261209-3\",\"package_id\":\"1796821380987116\",\"status\":\"picked_up\",\"previous_status\":\"waiting\",\"note\":null,\"changed_at\":\"2026-12-10T14:03:33.854Z\",\"sequence\":2}}",
  "{\"id\":\"evt_1796821380987116_3_on_the_way\",\"type\":\"package.status_changed\",\"created_at\":\"2026-12-10T14:03:37.011Z\",\"data\":{\"order_id\":\"afkar-test-20261209-3\",\"package_id\":\"1796821380987116\",\"status\":\"on_the_way\",\"previous_status\":\"picked_up\",\"note\":null,\"changed_at\":\"2026-12-10T14:03:36.304Z\",\"sequence\":3}}",
  "{\"id\":\"evt_1796821380987116_4_delivered\",\"type\":\"package.status_changed\",\"created_at\":\"2026-12-10T14:03:39.314Z\",\"data\":{\"order_id\":\"afkar-test-20261209-3\",\"package_id\":\"1796821380987116\",\"status\":\"delivered\",\"previous_status\":\"on_the_way\",\"note\":null,\"changed_at\":\"2026-12-10T14:03:38.583Z\",\"sequence\":4}}",
  "{\"id\":\"evt_1796821382488150_2_cancelled\",\"type\":\"package.status_changed\",\"created_at\":\"2026-12-10T14:03:41.710Z\",\"data\":{\"order_id\":\"afkar-test-20261209-4\",\"package_id\":\"1796821382488150\",\"status\":\"cancelled\",\"previous_status\":\"waiting\",\"note\":null,\"changed_at\":\"2026-12-10T14:03:40.863Z\",\"sequence\":2}}"
];

async function seedFour(state = "sent") {
  const { getDb } = await import("@/app/lib/db");
  const db = getDb();
  db.prepare(`DELETE FROM delivery_sends`).run();
  db.prepare(`DELETE FROM delivery_events`).run();
  for (let n = 1; n <= 4; n += 1) {
    db.prepare(
      `INSERT INTO delivery_sends (form_id, submission_id, provider, order_id, state, remote_id)
       VALUES (11, ?, 'shad1', ?, ?, '')`
    ).run(900 + n, `afkar-test-20261209-${n}`, state);
  }
  return db;
}

function statuses(db: any) {
  return db
    .prepare(`SELECT order_id, status, status_seq FROM delivery_sends ORDER BY order_id`)
    .all()
    .map((row: any) => `${row.order_id.slice(-1)}:${row.status}/${row.status_seq}`)
    .join(" ");
}

test("الإشعارات الحقيقية السبعة بتنطبّق كلها", async () => {
  const db = await seedFour();
  const { applyEvent, readShad1Event } = await import("@/app/lib/delivery/inbound");

  for (const raw of REAL_EVENTS) {
    const event = readShad1Event(JSON.parse(raw));
    assert.ok(event, `ما قدرنا نقرا ${raw.slice(0, 60)}`);
    assert.equal(applyEvent("shad1", event, raw), "applied");
  }

  // بالضبط اللي شدوان قالته بالرسالة، وبالضبط اللي رجّعه
  // `GET /orders/<id>` من عندهم.
  assert.equal(statuses(db), "1:picked_up/2 2:on_the_way/3 3:delivered/4 4:cancelled/2");

  const first = db.prepare(`SELECT remote_id FROM delivery_sends WHERE order_id='afkar-test-20261209-1'`).get() as any;
  assert.equal(first.remote_id, "1796821378178345", "معرّفهم انحفظ من الإشعار");
});

test("🔴 نفس السبعة معكوسين بالترتيب: النتيجة النهائية هي هي", async () => {
  // شدوان بتقول بدليلها إنّ الإشعارات بتوصل مش بالترتيب، وصار معنا
  // على ميتا فعلياً. فالحمولة الحقيقية لازم تمرق بالحاجز كمان.
  const db = await seedFour();
  const { applyEvent, readShad1Event } = await import("@/app/lib/delivery/inbound");

  for (const raw of [...REAL_EVENTS].reverse()) {
    applyEvent("shad1", readShad1Event(JSON.parse(raw))!, raw);
  }

  assert.equal(statuses(db), "1:picked_up/2 2:on_the_way/3 3:delivered/4 4:cancelled/2");
});

test("🔑 وكلهن بيحلّوا «ما منعرف» لو كانت الشحنة معلّقة", async () => {
  const db = await seedFour("unknown");
  const { applyEvent, readShad1Event } = await import("@/app/lib/delivery/inbound");

  for (const raw of REAL_EVENTS) {
    applyEvent("shad1", readShad1Event(JSON.parse(raw))!, raw);
  }

  const open = db.prepare(`SELECT COUNT(*) AS n FROM delivery_sends WHERE state <> 'sent'`).get() as any;
  assert.equal(open.n, 0, "ولا شحنة ضلّت معلّقة");
});
