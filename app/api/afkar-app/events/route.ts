import { NextResponse } from "next/server";
import { inboundSecret, receiveAppEvent, verifyInbound, type InboundAppEvent } from "@/app/lib/afkar-app/inbound";
import { receiveAppMessage } from "@/app/lib/afkar-app/chat";

/**
 * مدخل أحداث تطبيق أفكار.
 *
 * عنوانه عند التطبيق `AFKARWTS_OUTBOUND_URL`. **عام بالمنتصف** (مستثنى
 * بـ`middleware.ts`) لأنّ الطالب سيرفر مش متصفّح وما معه كوكي؛ اللي بيحمي
 * هو التوقيع لحاله.
 */

/** الجسم بينقرا **نصّاً** مش JSON: التوقيع على البايتات اللي وصلت بالضبط. */
export async function POST(request: Request) {
  const secret = inboundSecret();
  if (!secret) {
    // 🔴 503 مش 200: نجاح معناه إنّ التطبيق بيعلّم الحدث «انبعت» وبيرميه.
    // الرفض بيخلّيه بالطابور لحد ما ينضبط السرّ.
    return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 503 });
  }

  const body = await request.text();
  const ok = verifyInbound(
    body,
    request.headers.get("x-afkar-timestamp"),
    request.headers.get("x-afkar-signature"),
    secret
  );
  if (!ok) {
    return NextResponse.json({ error: "BAD_SIGNATURE" }, { status: 401 });
  }

  let event: InboundAppEvent;
  try {
    event = JSON.parse(body) as InboundAppEvent;
  } catch {
    return NextResponse.json({ error: "BAD_JSON" }, { status: 400 });
  }

  if (!event || typeof event.event_id !== "string" || !event.event_id || typeof event.type !== "string") {
    return NextResponse.json({ error: "BAD_EVENT" }, { status: 400 });
  }

  // رسالة شات من التطبيق: بتنزل بالإنبوكس. فشل سحب الصورة/الصوت = 502،
  // فالتطبيق بيعيد لاحقاً بدل ما ينكتب صف ناقص.
  if (event.type === "message.created") {
    const got = await receiveAppMessage({
      event_id: event.event_id,
      type: event.type,
      occurred_at: typeof event.occurred_at === "string" ? event.occurred_at : "",
      data: event.data && typeof event.data === "object" ? event.data : {}
    });
    return got.ok
      ? NextResponse.json({ ok: true, messageId: got.messageId })
      : NextResponse.json({ error: "MEDIA_UNAVAILABLE" }, { status: 502 });
  }

  // نوع ما منعرفه بينسجّل وبيرجع بنجاح: نوع جديد بالتطبيق لازم ما يسكّر
  // طابوره عنا.
  const result = receiveAppEvent({
    event_id: event.event_id,
    type: event.type,
    occurred_at: typeof event.occurred_at === "string" ? event.occurred_at : "",
    data: event.data && typeof event.data === "object" ? event.data : {}
  });

  return NextResponse.json({ ok: true, duplicate: result.duplicate, taskId: result.taskId });
}
