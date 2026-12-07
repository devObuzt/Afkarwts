import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

const SECRET = "whsec_testsecret_0123456789";

function sign(raw: string, secret = SECRET, stamp = Math.floor(Date.now() / 1000)) {
  const sig = `v1=${crypto.createHmac("sha256", secret).update(`${stamp}.${raw}`).digest("hex")}`;
  return { stamp: String(stamp), sig };
}

function shad1Body(over: Record<string, unknown> = {}, data: Record<string, unknown> = {}) {
  return JSON.stringify({
    id: "evt_1",
    type: "package.status_changed",
    created_at: "2026-12-07T11:00:00.000Z",
    ...over,
    data: {
      order_id: "afkar-11-436",
      package_id: "pkg-9",
      status: "on_the_way",
      previous_status: "in_storage",
      note: null,
      changed_at: "2026-12-07T11:00:00.000Z",
      sequence: 3,
      ...data
    }
  });
}

async function seed(state = "sent") {
  const { getDb } = await import("@/app/lib/db");
  const db = getDb();
  db.prepare(`DELETE FROM delivery_sends`).run();
  db.prepare(`DELETE FROM delivery_events`).run();
  db.prepare(
    `INSERT INTO delivery_sends (form_id, submission_id, provider, order_id, state, remote_id)
     VALUES (11, 436, 'shad1', 'afkar-11-436', ?, '')`
  ).run(state);
  return db;
}

test("توقيع صح بيمرق", async () => {
  const { verifyShad1 } = await import("@/app/lib/delivery/inbound");
  const raw = shad1Body();
  const { stamp, sig } = sign(raw);
  assert.equal(verifyShad1(raw, stamp, sig, SECRET).ok, true);
});

test("🔴 جسم متغيّر بعد التوقيع بينرفض — ولو حرف", async () => {
  const { verifyShad1 } = await import("@/app/lib/delivery/inbound");
  const raw = shad1Body();
  const { stamp, sig } = sign(raw);
  const tampered = raw.replace('"on_the_way"', '"delivered"');
  assert.equal(verifyShad1(tampered, stamp, sig, SECRET).ok, false);
});

test("سرّ تاني بينرفض، وبلا سرّ مركّب ما في تحقق", async () => {
  const { verifyShad1 } = await import("@/app/lib/delivery/inbound");
  const raw = shad1Body();
  const { stamp, sig } = sign(raw);
  assert.equal(verifyShad1(raw, stamp, sig, "whsec_another").ok, false);
  assert.equal(verifyShad1(raw, stamp, sig, "").ok, false);
});

test("طابع وقت أقدم من 5 دقايق بينرفض", async () => {
  const { verifyShad1 } = await import("@/app/lib/delivery/inbound");
  const raw = shad1Body();
  const old = Math.floor(Date.now() / 1000) - 400;
  const { stamp, sig } = sign(raw, SECRET, old);
  const result = verifyShad1(raw, stamp, sig, SECRET);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.why, /5 دقايق/);
  }
});

test("🔑 ترويسة فيها توقيعين — يكفي واحد يطابق (تدوير السرّ)", async () => {
  // وقت التدوير شدوان بتوقّع بالقديم والجديد مع بعض لـ24 ساعة.
  // مستلم بيفحص توقيع واحد بس بيوقف بنص التدوير.
  const { verifyShad1 } = await import("@/app/lib/delivery/inbound");
  const raw = shad1Body();
  const stamp = String(Math.floor(Date.now() / 1000));
  const oldSig = `v1=${crypto.createHmac("sha256", "whsec_old").update(`${stamp}.${raw}`).digest("hex")}`;
  const newSig = `v1=${crypto.createHmac("sha256", SECRET).update(`${stamp}.${raw}`).digest("hex")}`;

  assert.equal(verifyShad1(raw, stamp, `${oldSig}, ${newSig}`, SECRET).ok, true, "الجديد بالآخر");
  assert.equal(verifyShad1(raw, stamp, `${newSig},${oldSig}`, SECRET).ok, true, "الجديد بالأول");
  assert.equal(verifyShad1(raw, stamp, `${oldSig},${oldSig}`, SECRET).ok, false, "ولا واحد بيطابق");
});

test("الحالة بتنطبّق على الشحنة", async () => {
  const db = await seed();
  const { applyEvent, readShad1Event } = await import("@/app/lib/delivery/inbound");
  const raw = shad1Body();
  const result = applyEvent("shad1", readShad1Event(JSON.parse(raw))!, raw);
  assert.equal(result, "applied");

  const row = db.prepare(`SELECT status, status_seq, remote_id FROM delivery_sends WHERE order_id='afkar-11-436'`).get() as any;
  assert.equal(row.status, "on_the_way");
  assert.equal(row.status_seq, 3);
  assert.equal(row.remote_id, "pkg-9", "معرّفهم انحفظ من الإشعار");
});

test("🔴 نفس الإشعار مرتين: التاني بيرد تكرار بلا ما يعمل إشي", async () => {
  await seed();
  const { applyEvent, readShad1Event } = await import("@/app/lib/delivery/inbound");
  const raw = shad1Body();
  const event = readShad1Event(JSON.parse(raw))!;
  assert.equal(applyEvent("shad1", event, raw), "applied");
  // لو التاني ردّ خطأ، شدوان بتعيد 8 مرات ورود فينيتي للأبد.
  assert.equal(applyEvent("shad1", event, raw), "duplicate");
});

test("🔴 إشعار قديم متأخّر ما بيرجّع الحالة لورا", async () => {
  const db = await seed();
  const { applyEvent, readShad1Event } = await import("@/app/lib/delivery/inbound");

  const delivered = shad1Body({ id: "evt_5" }, { status: "delivered", sequence: 5 });
  assert.equal(applyEvent("shad1", readShad1Event(JSON.parse(delivered))!, delivered), "applied");

  // وبعدها بيوصل «بالطريق» تبع سيكونس 3 — متأخّر بالطريق.
  const late = shad1Body({ id: "evt_3" }, { status: "on_the_way", sequence: 3 });
  assert.equal(applyEvent("shad1", readShad1Event(JSON.parse(late))!, late), "stale");

  const row = db.prepare(`SELECT status, status_seq FROM delivery_sends WHERE order_id='afkar-11-436'`).get() as any;
  assert.equal(row.status, "delivered", "ضلّت انسلّمت");
  assert.equal(row.status_seq, 5);
});

test("🔑 إشعار بيحلّ «ما منعرف» — الشحنة انعملت فعلاً", async () => {
  // رود فينيتي تعثّرت بالرد، فالسطر انكتب unknown ومقفول ضد الإعادة.
  // وصول إشعار إلها هو إثبات إنها انعملت، ومعه معرّفها عندهم.
  const { getDb } = await import("@/app/lib/db");
  const db = getDb();
  db.prepare(`DELETE FROM delivery_sends`).run();
  db.prepare(`DELETE FROM delivery_events`).run();
  db.prepare(
    `INSERT INTO delivery_sends (form_id, submission_id, provider, order_id, state, error)
     VALUES (11, 900, 'roadfn', 'afkar-11-900', 'unknown', 'انقطاع بالاتصال')`
  ).run();

  const { applyEvent, readRoadfnEvent } = await import("@/app/lib/delivery/inbound");
  const raw = JSON.stringify({
    event: "shipment.updated",
    businessUserId: 123,
    triggeredAt: "2026-12-07T10:15:30.123Z",
    data: {
      shipmentId: 3186344,
      trackingNumber: "afkar-11-900",
      statusId: 18,
      lastUpdate: "2026-12-07T10:15:29.400"
    }
  });
  assert.equal(applyEvent("roadfn", readRoadfnEvent(JSON.parse(raw))!, raw), "applied");

  const row = db.prepare(`SELECT state, status, remote_id, error FROM delivery_sends WHERE order_id='afkar-11-900'`).get() as any;
  assert.equal(row.state, "sent", "انقلبت لـsent لحالها");
  assert.equal(row.status, "18");
  assert.equal(row.remote_id, "3186344");
  assert.equal(row.error, "", "والخطأ القديم انشال");
});

test("«ping» تبع شدوان بتنتسجّل وبتمرق بلا شحنة", async () => {
  await seed();
  const { applyEvent, readShad1Event } = await import("@/app/lib/delivery/inbound");
  const raw = JSON.stringify({ id: "evt_ping", type: "ping", data: {} });
  assert.equal(applyEvent("shad1", readShad1Event(JSON.parse(raw))!, raw), "unmatched");
});

test("إشعار لشحنة ما لقيناها بينحفظ خام مع السبب", async () => {
  const db = await seed();
  const { applyEvent, readShad1Event } = await import("@/app/lib/delivery/inbound");
  const raw = shad1Body({ id: "evt_x" }, { order_id: "afkar-99-1", package_id: "pkg-x" });
  assert.equal(applyEvent("shad1", readShad1Event(JSON.parse(raw))!, raw), "unmatched");

  const row = db.prepare(`SELECT skipped_why, payload FROM delivery_events WHERE event_key='evt_x'`).get() as any;
  assert.match(row.skipped_why, /ما لقينا/);
  assert.ok(row.payload.includes("afkar-99-1"), "الخام محفوظ — هو الدليل الوحيد");
});

test("🔒 مقارنة المفتاح بوقت ثابت ما ترمي على طول مختلف", async () => {
  const { timingSafeEqual } = await import("@/app/lib/delivery/inbound");
  assert.equal(timingSafeEqual("abc", "abcdef"), false);
  assert.equal(timingSafeEqual("", "x"), false);
  assert.equal(timingSafeEqual("same", "same"), true);
});

test("إشعار رود فينيتي بلا شحنة بينتجاهل", async () => {
  const { readRoadfnEvent } = await import("@/app/lib/delivery/inbound");
  assert.equal(readRoadfnEvent({ event: "shipment.updated", data: {} }), null);
  assert.equal(readRoadfnEvent({ data: { shipmentId: 1 } }), null);
});
