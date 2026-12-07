import crypto from "node:crypto";
import { getDb } from "@/app/lib/db";
import type { CarrierKey } from "./carriers";

/**
 * استقبال إشعارات الحالة من شركات التوصيل.
 *
 * ## 🔑 الشركتين مختلفتين بالجوهر، مش بالشكل
 *
 * | | شدوان | رود فينيتي |
 * |---|---|---|
 * | توقيع | ✅ HMAC-SHA256 | ❌ **ولا توقيع** |
 * | معرّف إشعار | ✅ `id` | ❌ **ولا معرّف** |
 * | ترتيب | ✅ `sequence` | ❌ وقت وبس |
 * | إعادة المحاولة | لـ8 مرات | **بلا حد نهائي** |
 *
 * 🔴 **ودليل رود فينيتي بيقول نصّاً: «لا تتحقق من توقيع غير موجود».**
 * فحراستها بمفتاح `X-API-Key` إحنا بنحطّه بلوحتهم — وهاد أضعف من
 * توقيع (ما بيثبت إنّ الجسم ما انغيّر)، بس هو الموجود. لهيك المفتاح
 * لازم يكون طويل وعشوائي، والمقارنة بوقت ثابت.
 *
 * ## اللي كل مستلم لازم يعمله
 *
 * 1. **يرد 2xx بسرعة.** شدوان بدها رد بـ10 ثواني وإلا بتعيد 8 مرات،
 *    ورود فينيتي مهلتها 30 ثانية وبتعيد **للأبد**.
 * 2. **التكرار يرد نجاح** بلا ما يعمل إشي. إشعار بينوصل أكتر من مرة
 *    عند التنتين؛ لو التاني ردّ خطأ بيضلوا يعيدوا.
 * 3. **الترتيب محروس.** الإشعارات بتوصل مش بالترتيب — شدوان بتقولها
 *    بدليلها، وصار معنا على ميتا (وصلت «delivered» قبل «sent»). بلا
 *    حاجز، إشعار قديم متأخّر بيرجّع الشحنة لحالة سابقة.
 */

export type InboundEvent = {
  /** مفتاح التكرار. */
  key: string;
  type: string;
  /** معرّف الطلبية عندنا، إذا الإشعار حمله. */
  orderId: string;
  /** معرّف الشحنة عندهم. */
  remoteId: string;
  status: string;
  note: string;
  changedAt: string;
  /** الترتيب — أكبر يعني أحدث. */
  seq: number;
};

/**
 * تحقّق توقيع شدوان.
 *
 * التوقيع `v1=` + HMAC-SHA256 hex لـ`"<الطابع>.<الجسم الخام>"`.
 *
 * 🔑 **لازم الجسم الخام مش JSON معاد ترميزه** — أي إعادة ترميز بتغيّر
 * المسافات وترتيب المفاتيح فالتوقيع ما بيطابق.
 *
 * 🔑 **والترويسة بتقدر تحمل أكتر من توقيع مفصولين بفاصلة، ويكفي
 * واحد يطابق.** هاد مش ترف: وقت تدوير السرّ، شدوان بتوقّع بالقديم
 * **والجديد** مع بعض لـ24 ساعة. مستلم بيفحص توقيع واحد بس بيوقف
 * بنص التدوير.
 */
export function verifyShad1(raw: string, timestamp: string, signature: string, secret: string, now = Date.now()) {
  if (!secret) {
    return { ok: false as const, why: "سرّ الويبهوك مش مركّب" };
  }

  const stamp = Number(timestamp);
  if (!Number.isFinite(stamp)) {
    return { ok: false as const, why: "طابع وقت مش رقم" };
  }
  // ±5 دقايق — بيمنع إعادة بثّ إشعار قديم انتسجّل.
  if (Math.abs(now / 1000 - stamp) > 300) {
    return { ok: false as const, why: "طابع الوقت أقدم من 5 دقايق" };
  }

  const expected = `v1=${crypto.createHmac("sha256", secret).update(`${timestamp}.${raw}`).digest("hex")}`;
  const given = signature.split(",").map((one) => one.trim());

  const matched = given.some((one) => timingSafeEqual(one, expected));
  return matched ? { ok: true as const } : { ok: false as const, why: "التوقيع ما طابق" };
}

/** مقارنة بوقت ثابت — طول مختلف بيرجّع false بلا ما يرمي. */
export function timingSafeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) {
    return false;
  }
  return crypto.timingSafeEqual(left, right);
}

/** قراءة إشعار شدوان. */
export function readShad1Event(body: Record<string, unknown>): InboundEvent | null {
  const data = (body.data ?? {}) as Record<string, unknown>;
  const key = String(body.id ?? "");
  if (!key) {
    return null;
  }
  return {
    key,
    type: String(body.type ?? ""),
    orderId: String(data.order_id ?? ""),
    remoteId: String(data.package_id ?? ""),
    status: String(data.status ?? ""),
    note: data.note === null || data.note === undefined ? "" : String(data.note),
    changedAt: String(data.changed_at ?? body.created_at ?? ""),
    seq: Number(data.sequence ?? 0) || 0
  };
}

/**
 * قراءة إشعار رود فينيتي.
 *
 * 🔴 **ما إلهم معرّف إشعار، فالمفتاح بينتركّب عنّا** — دليلهم بيقترح
 * `{event}:{businessUserId}:{triggeredAt}` وهاد اللي منستعمله، ومعه
 * الشحنة والحالة عشان تغييرين بنفس الملي ثانية ما يلحسوا بعض.
 *
 * ⚠️ **وما إلهم `sequence`.** فالترتيب من `lastUpdate` — ووقت
 * `triggeredAt` بدليلهم هو **وقت دخول الطابور مش وقت الوصول**، فهو
 * أحسن اللي موجود مش ضمانة. نتيجتها: تغييرين بنفس الثانية بيقدر
 * التاني ما ينطبّق. الحالة الأخيرة بتضل صحيحة، والخام محفوظ كلّه.
 */
export function readRoadfnEvent(body: Record<string, unknown>): InboundEvent | null {
  const data = (body.data ?? {}) as Record<string, unknown>;
  const type = String(body.event ?? "");
  const triggered = String(body.triggeredAt ?? "");
  const shipmentId = String(data.shipmentId ?? "");
  if (!type || !shipmentId) {
    return null;
  }

  const status = data.statusId === undefined || data.statusId === null ? "" : String(data.statusId);
  const lastUpdate = Date.parse(String(data.lastUpdate ?? triggered));

  return {
    key: `${type}:${String(body.businessUserId ?? "")}:${triggered}:${shipmentId}:${status}`,
    type,
    // بعتنا `ShipmentTrackingNo` من عندنا، فبيرجع فيه معرّفنا — وإذا
    // ولّدوا واحد من عندهم، المطابقة بتصير على `remoteId`.
    orderId: String(data.trackingNumber ?? ""),
    remoteId: shipmentId,
    status,
    note: String(data.note ?? data.remarks ?? ""),
    changedAt: String(data.lastUpdate ?? triggered),
    seq: Number.isFinite(lastUpdate) ? lastUpdate : 0
  };
}

export type ApplyResult = "applied" | "duplicate" | "stale" | "unmatched";

/**
 * تسجيل الإشعار وتطبيقه على الشحنة.
 *
 * 🔑 **السطر بالسجل بينكتب أول إشي، والفهرس الفريد هو اللي يكشف
 * التكرار.** فمرتين بنفس اللحظة بتنكسر عند القاعدة، مش بفحص قرأ-ثم-كتب
 * بيقدر يمرق بينهن.
 */
export function applyEvent(provider: CarrierKey, event: InboundEvent, raw: string): ApplyResult {
  const db = getDb();

  try {
    db.prepare(
      `INSERT INTO delivery_events (provider, event_key, event_type, order_id, remote_id, status, seq, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      provider,
      event.key,
      event.type,
      event.orderId,
      event.remoteId,
      event.status,
      event.seq,
      raw.slice(0, 8000)
    );
  } catch {
    // وصل قبل. الرد لازم يكون نجاح وإلا بيضلوا يعيدوا.
    return "duplicate";
  }

  const mark = (why: string) =>
    db
      .prepare(`UPDATE delivery_events SET skipped_why = ? WHERE provider = ? AND event_key = ?`)
      .run(why, provider, event.key);

  // «ping» تبع شدوان ما إلها شحنة — بتنتسجّل وبتمرق.
  if (event.type === "ping" || !event.status) {
    mark(event.type === "ping" ? "فحص ربط" : "بلا حالة");
    return "unmatched";
  }

  const row = findShipment(provider, event);
  if (!row) {
    // 🔑 الإشعار بينحفظ برضو: شحنة ما لقيناها اليوم بتقدر تكون شحنة
    // انبعتت من إيد حدا تاني، والخام هو الدليل الوحيد عليها.
    mark("ما لقينا الشحنة");
    return "unmatched";
  }

  // حاجز الترتيب.
  if (event.seq > 0 && row.status_seq > 0 && event.seq <= row.status_seq) {
    mark(`أقدم من المسجّل (${event.seq} ≤ ${row.status_seq})`);
    return "stale";
  }

  /**
   * 🔑 **وهون الإشعار بيحلّ حالة «ما منعرف».**
   *
   * لمّا رود فينيتي تتعثّر بالرد، الشحنة بتنكتب `unknown` وبتضل
   * مقفولة ضد الإعادة لحد ما يفحصها إنسان. بس إذا وصل إشعار إلها،
   * **هاد إثبات إنها انعملت** — ومعه معرّفها عندهم. فبتنقلب
   * `sent` لحالها، وما بقي حدا يفحص إشي. السلسلة بتسكّر لحالها.
   */
  const resolved = row.state === "unknown";

  db.prepare(
    `UPDATE delivery_sends
        SET status = ?, status_note = ?, status_at = ?, status_seq = ?,
            state = CASE WHEN state = 'unknown' THEN 'sent' ELSE state END,
            remote_id = CASE WHEN remote_id = '' THEN ? ELSE remote_id END,
            error = CASE WHEN state = 'unknown' THEN '' ELSE error END
      WHERE id = ?`
  ).run(event.status, event.note, event.changedAt, event.seq, event.remoteId, row.id);

  db.prepare(`UPDATE delivery_events SET applied = 1, skipped_why = ? WHERE provider = ? AND event_key = ?`).run(
    resolved ? "وحلّت «ما منعرف»" : "",
    provider,
    event.key
  );

  return "applied";
}

type ShipmentRow = { id: number; state: string; status_seq: number };

/**
 * الشحنة اللي الإشعار بيحكي عنها.
 *
 * 🔑 **المطابقة على معرّفهم أولاً** — لأنه **وحيد**، بينما معرّفنا
 * (`afkar-<استمارة>-<تسجيل>`) صار بيتكرّر بين البيئتين: نفس الدفعة
 * بتقدر تنبعت تجريبي وبعدها حقيقي، فبيصير سطرين شغّالين بنفس
 * `order_id` والإشعار ما بيحمل البيئة. معرّفهم بيفصل بينهن بلا تخمين.
 *
 * وبالرجوع على معرّفنا، **الأولوية للسطر اللي لسّه بلا معرّف** —
 * هاد هو سطر «ما منعرف» اللي الإشعار جاي يحلّه؛ السطر المحلول عندو
 * معرّف أصلاً وما بينلاقى هون إلا لو ما ظبط التأشير.
 */
function findShipment(provider: CarrierKey, event: InboundEvent): ShipmentRow | null {
  const db = getDb();

  if (event.remoteId) {
    const byRemote = db
      .prepare(
        `SELECT id, state, status_seq FROM delivery_sends
          WHERE provider = ? AND remote_id = ? AND state <> 'failed'
          ORDER BY id DESC LIMIT 1`
      )
      .get(provider, event.remoteId) as ShipmentRow | undefined;
    if (byRemote) {
      return byRemote;
    }
  }

  if (event.orderId) {
    const byOrder = db
      .prepare(
        `SELECT id, state, status_seq FROM delivery_sends
          WHERE provider = ? AND order_id = ? AND state <> 'failed'
          ORDER BY (remote_id <> '') ASC, id DESC LIMIT 1`
      )
      .get(provider, event.orderId) as ShipmentRow | undefined;
    if (byOrder) {
      return byOrder;
    }
  }

  return null;
}

/** تجميعة الحالات لاستمارة — «انسلّمت 12 · بالطريق 5». */
export function statusTally(formId: number, provider: CarrierKey) {
  return getDb()
    .prepare(
      `SELECT status, COUNT(*) AS n FROM delivery_sends
        WHERE form_id = ? AND provider = ? AND status <> '' AND state <> 'failed'
        GROUP BY status ORDER BY n DESC`
    )
    .all(formId, provider) as Array<{ status: string; n: number }>;
}
