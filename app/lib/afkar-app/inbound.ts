import { createHmac, timingSafeEqual } from "node:crypto";
import { getDb, getMember } from "../db";
import { recordAction } from "../users/audit";

/**
 * الاتجاه الراجع: أحداث من تطبيق أفكار لـHeartBeat.
 *
 * `client.ts` بيبعت لهناك (انضمام، تغيير مرافِقة). هون منستقبل: دخول أول
 * مرة، طلب مساعدة، طلب مراجعة، محو حساب.
 *
 * 🔒 **سرّ لكل اتجاه.** الطالع موقّع بـ`AFKAR_APP_EVENTS_SECRET` والداخل
 * بينتحقّق بـ`AFKAR_APP_INBOUND_SECRET` (= `AFKARWTS_OUTBOUND_SECRET` عند
 * التطبيق). سرّ واحد مشترك معناه إنّ أي جهة فيها نسخة منه تقدر تزيّف رسايل
 * الجهة التانية.
 */

const SKEW_SECONDS = 300;

export type AppEventKind =
  | "member.first_login"
  | "member.deleted"
  | "support.requested"
  | "review.requested"
  | string;

export type InboundAppEvent = {
  event_id: string;
  type: AppEventKind;
  occurred_at: string;
  data: Record<string, unknown>;
};

export function inboundSecret(): string | null {
  const secret = process.env.AFKAR_APP_INBOUND_SECRET;
  return secret ? secret : null;
}

/** نفس حساب التوقيع عند التطبيق: `sha256=hex(hmac(secret, "<ts>.<body>"))`. */
export function signInbound(body: string, timestamp: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

/**
 * التحقّق من التوقيع والطابع.
 *
 * 🔑 **المقارنة لازم تكون بزمن ثابت** — مقارنة نصّية بترجع بأول بايت
 * مختلف، وهاد بيخلّي التوقيع يُستخرَج بايت بايت. و**الطابع جزء من
 * التوقيع**، فنافذة الـ٣٠٠ ثانية بتمنع إعادة بثّ طلب قديم موقّع صح.
 */
export function verifyInbound(
  body: string,
  timestamp: string | null,
  signature: string | null,
  secret: string,
  now = new Date()
): boolean {
  if (!timestamp || !signature) {
    return false;
  }
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds) || Math.abs(now.getTime() / 1000 - seconds) > SKEW_SECONDS) {
    return false;
  }
  const expected = Buffer.from(signInbound(body, timestamp, secret));
  const got = Buffer.from(signature);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

/**
 * منين منعرف مين هي.
 *
 * التطبيق بيحمل `afkarwts_person_id` — وهو **رقم المنتسبة عندنا** بالضبط،
 * لأنّ `enrollmentEvent` بيبعت `person_id: String(person.id)`. وبنتأكّد إنّ
 * الصف موجود قبل أي كتابة: `followups.member_id` بمفتاح أجنبي و`NOT NULL`.
 */
export function memberFromEvent(event: InboundAppEvent): number | null {
  const raw = event.data?.afkarwts_person_id;
  const id = typeof raw === "string" ? Number(raw) : typeof raw === "number" ? raw : NaN;
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return getMember(id) ? id : null;
}

function clip(value: unknown, max: number): string {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** نص المهمة اللي بتفتح لطقم الشغل. فاضي = الحدث بينسجّل بلا مهمة. */
export function taskReasonFor(event: InboundAppEvent): string {
  if (event.type === "support.requested") {
    const topic = clip(event.data?.topic, 60);
    const message = clip(event.data?.message, 400);
    const tail = [topic, message].filter(Boolean).join(" — ");
    return tail ? `طلبت مساعدة من التطبيق: ${tail}` : "طلبت مساعدة من التطبيق";
  }
  if (event.type === "review.requested") {
    const note = clip(event.data?.note, 400);
    return note ? `طلبت مراجعة من التطبيق: ${note}` : "طلبت مراجعة من التطبيق";
  }
  if (event.type === "member.deleted") {
    return "محت حسابها من التطبيق";
  }
  return "";
}

export type AppEventResult = { stored: boolean; duplicate: boolean; taskId: number | null };

/**
 * بينسجّل الحدث وبيفتح مهمة إذا إلها محل.
 *
 * 🔴 **التسليم «مرة على الأقل»** — التطبيق بيعيد البعث إذا وقع بين الـPOST
 * وتسجيله. فـ`event_id` مفتاح أساسي، والمكرّر بينرجع كمكرّر **بنجاح**: لو
 * رجّعناله خطأ بيضلّ يعيد المحاولة للأبد بتأخير متزايد.
 */
export function receiveAppEvent(event: InboundAppEvent, now = new Date()): AppEventResult {
  const db = getDb();
  const seen = db.prepare("SELECT event_id FROM afkar_app_events WHERE event_id = ?").get(event.event_id);
  if (seen) {
    return { stored: false, duplicate: true, taskId: null };
  }

  const memberId = memberFromEvent(event);
  const reason = taskReasonFor(event);
  let taskId: number | null = null;

  if (memberId && reason) {
    const result = db
      .prepare("INSERT INTO followups (member_id, kind, reason, state) VALUES (?, 'manual', ?, 'open')")
      .run(memberId, reason);
    taskId = Number(result.lastInsertRowid);
  }

  // شو انعمل بالحدث، محفوظ معه: «انفتحت مهمة» مقابل «ما لقينا المنتسبة»
  // بيفرّقوا بين حدث اشتغل وحدث وصل وضاع.
  const outcome = taskId ? `task:${taskId}` : memberId ? "recorded" : reason ? "unknown_member" : "recorded";

  db.prepare(
    `INSERT INTO afkar_app_events (event_id, type, member_id, occurred_at, payload, outcome, received_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    event.event_id,
    event.type,
    memberId,
    typeof event.occurred_at === "string" ? event.occurred_at : "",
    JSON.stringify(event.data ?? {}),
    outcome,
    now.toISOString()
  );

  recordAction({
    userId: null,
    actor: "تطبيق أفكار",
    action: "app.event",
    subjectType: memberId ? "member" : "",
    subjectId: memberId ?? "",
    subjectLabel: event.type,
    detail: outcome
  });

  return { stored: true, duplicate: false, taskId };
}

export function listAppEvents(limit = 50) {
  return getDb()
    .prepare(
      `SELECT event_id AS eventId, type, member_id AS memberId, occurred_at AS occurredAt,
              outcome, received_at AS receivedAt
         FROM afkar_app_events ORDER BY received_at DESC, rowid DESC LIMIT ?`
    )
    .all(limit) as Array<{
    eventId: string;
    type: string;
    memberId: number | null;
    occurredAt: string;
    outcome: string;
    receivedAt: string;
  }>;
}
