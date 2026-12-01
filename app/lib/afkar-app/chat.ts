import { createMessage, getDb } from "../db";
import { createStoredMediaFilename, writeMediaFile } from "../media-store";
import { messagePreview, sendPushToDevices } from "../push";
import { appAdmin, appAdminBytes } from "./client";
import { memberFromEvent, receiveAppEvent, type InboundAppEvent } from "./inbound";

/**
 * الشات بين تطبيق أفكار والإنبوكس.
 *
 * الرسالة من التطبيق بتنزل **بنفس محادثة الواتساب** تبع المنتسبة، بس عليها
 * `channel = 'app'` — والإنبوكس بيرسم عليها ليبل «آب». ما في شاشة تانية.
 * الرد من الإنبوكس بيرجع للتطبيق عبر `/admin/v1/chat`، وهناك بيطلعلها Push.
 */

/** المستلم بلا مستخدم: سحب الميديا بيصير باسم HeartBeat نفسه. */
const SYSTEM_STAFF = { id: 0, name: "HeartBeat", role: "owner" };

type FetchBytes = (appMessageId: string) => Promise<{ bytes: ArrayBuffer; type: string } | null>;

const fetchFromApp: FetchBytes = async (id) => {
  const got = await appAdminBytes(SYSTEM_STAFF, `/admin/v1/chat/${encodeURIComponent(id)}/media`);
  return got.ok ? { bytes: got.bytes, type: got.type } : null;
};

const str = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * رسالة وصلت من التطبيق (`message.created`).
 *
 * 🔴 **الميديا لازم توصل قبل ما ينكتب صف.** إذا السحب فشل منرجّع فشل، فالتطبيق
 * بيعيد الحدث لاحقاً — أحسن من صف «صورة» فاضي بالإنبوكس ما حدا بيعرف إنه ناقص.
 * والمكرّر (نفس `message_id`) بيرجع نجاح بلا صف جديد: التسليم «مرة على الأقل».
 */
export async function receiveAppMessage(
  event: InboundAppEvent,
  fetchBytes: FetchBytes = fetchFromApp
): Promise<{ ok: true; messageId: number | null } | { ok: false }> {
  const appMessageId = str(event.data?.message_id);
  const memberId = memberFromEvent(event);
  if (!appMessageId || !memberId) {
    receiveAppEvent(event);
    return { ok: true, messageId: null };
  }

  const had = getDb().prepare("SELECT id FROM messages WHERE app_message_id = ?").get(appMessageId) as { id: number } | undefined;
  if (had) {
    receiveAppEvent(event);
    return { ok: true, messageId: had.id };
  }

  const kind = str(event.data?.kind);
  const text = str(event.data?.text).trim();
  let media: { url: string; mime: string; filename: string } | null = null;
  if (kind === "image" || kind === "audio") {
    const got = await fetchBytes(appMessageId);
    if (!got) {
      return { ok: false };
    }
    const mime = str(event.data?.mime) || got.type;
    const filename = createStoredMediaFilename({ messageId: `app-${appMessageId}`, mimeType: mime });
    media = { url: writeMediaFile(filename, new Uint8Array(got.bytes)), mime, filename };
  }

  const message = createMessage({
    memberId,
    direction: "incoming",
    messageType: kind === "image" || kind === "audio" ? kind : "text",
    body: text || (kind === "image" ? "صورة" : kind === "audio" ? "Voice message" : ""),
    status: "received",
    mediaUrl: media?.url ?? null,
    mediaMimeType: media?.mime ?? null,
    mediaFilename: media?.filename ?? null,
    channel: "app",
    appMessageId
  });
  receiveAppEvent(event);

  const name = (getDb().prepare("SELECT name FROM members WHERE id = ?").get(memberId) as { name?: string } | undefined)?.name ?? "";
  void sendPushToDevices({ title: `${name} · آب`, body: messagePreview({ type: message.messageType, body: text }), memberId })
    .catch((error) => console.error("Push notification failed:", error));

  return { ok: true, messageId: message.id };
}

/** القناة اللي الرد بيروح فيها افتراضياً: نفس قناة آخر رسالة إجت منها. */
export function replyChannelFor(memberId: number): "whatsapp" | "app" {
  const row = getDb()
    .prepare("SELECT channel FROM messages WHERE member_id = ? AND direction = 'incoming' ORDER BY created_at DESC, id DESC LIMIT 1")
    .get(memberId) as { channel?: string } | undefined;
  return row?.channel === "app" ? "app" : "whatsapp";
}

/** هل إلها محادثة بالتطبيق أصلاً — بلاها ما في معنى لزرّ «آب» بالإنبوكس. */
export function hasAppChat(memberId: number): boolean {
  return Boolean(getDb().prepare("SELECT 1 FROM messages WHERE member_id = ? AND channel = 'app' LIMIT 1").get(memberId));
}

/** التطبيق بيعرض صور وصوت بس — فيديو أو ملف ما إلهم محل هناك. */
export function appMediaKind(mime: string): "image" | "audio" | null {
  const clean = mime.split(";")[0].trim().toLowerCase();
  if (["image/jpeg", "image/png", "image/webp"].includes(clean)) return "image";
  if (["audio/mpeg", "audio/mp4", "audio/m4a", "audio/x-m4a", "audio/aac", "audio/ogg"].includes(clean)) return "audio";
  return null;
}

type Staff = { id: number; name: string; role: string };
type Sent = { id: string };

/** رد من الإنبوكس للتطبيق. الصف بينكتب «pending» قبل، وبيتحدّث حسب رد التطبيق — زي الواتساب. */
export async function sendToApp(
  user: Staff,
  input: { memberId: number; kind: "text" | "image" | "audio"; text: string; bytes?: Uint8Array; mime?: string; mediaUrl?: string; filename?: string }
) {
  const pending = createMessage({
    memberId: input.memberId,
    direction: "outgoing",
    messageType: input.kind,
    body: input.text || (input.kind === "image" ? "صورة" : input.kind === "audio" ? "Voice message" : ""),
    status: "pending",
    mediaUrl: input.mediaUrl ?? null,
    mediaMimeType: input.mime ?? null,
    mediaFilename: input.filename ?? null,
    channel: "app"
  });
  const result = await appAdmin<Sent>(user, "/admin/v1/chat", {
    method: "POST",
    body: {
      person_id: String(input.memberId),
      staff_name: user.name,
      kind: input.kind,
      text: input.text,
      ...(input.bytes ? { media: Buffer.from(input.bytes).toString("base64"), mime: input.mime } : {})
    }
  });
  const db = getDb();
  if (result.ok) {
    db.prepare("UPDATE messages SET status = 'delivered', app_message_id = ? WHERE id = ?").run(result.data.id, pending.id);
  } else {
    const error = result.status === 404 ? "ما إلها حساب بالتطبيق." : "التطبيق ما ردّ — ما انبعتت.";
    db.prepare("UPDATE messages SET status = 'failed', error = ? WHERE id = ?").run(error, pending.id);
  }
  const row = db.prepare("SELECT status, error FROM messages WHERE id = ?").get(pending.id) as { status: string; error: string | null };
  return { ok: result.ok, messageId: pending.id, error: row.error };
}
