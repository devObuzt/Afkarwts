import { NextResponse } from "next/server";
import { applyEvent, readShad1Event, verifyShad1 } from "@/app/lib/delivery/inbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * مستلم إشعارات شدوان.
 *
 * عنوانه عندهم: `https://www.afkarheartbeat.com/api/webhook/delivery/shad1`
 *
 * ✅ **انسجّل على الحساب الحقيقي 20.12.2026** بـ`PUT /webhook`، والسرّ
 * راح على `SHAD1_WEBHOOK_SECRET` بريلواي. وانفحص بفحصهم الموقّع
 * (`POST /webhook/test`): شدوان سجّلت `last_delivery.http_code: 200`
 * يعني التوقيع انقبل عنّا. ومحاولة بتوقيع مؤلّف بنفس الدقيقة رجعت
 * **401** — يعني الحارس شغّال مش بس الطريق مفتوح.
 *
 * ⚠️ **ولو تدوّر السرّ، لازم ينتبدّل بريلواي بنفس الساعة**: شدوان
 * بتوقّع بالقديم والجديد مع بعض 24 ساعة وبس، وبعدها كل إشعار بينرفض
 * **بصمت من طرفنا** — الشحنات بتضل توصل والحالات بتوقف تتحدّث.
 *
 * 🔑 **الجسم بينقرا خام قبل أي تحليل** — التوقيع على النص زي ما وصل،
 * وأي إعادة ترميز لـJSON بتغيّر المسافات وترتيب المفاتيح فالتوقيع ما
 * بيطابق. لهيك `request.text()` أول إشي، و`JSON.parse` بعد التحقق.
 *
 * 🔑 **والرد 2xx بـ10 ثواني** وإلا بيعيدوا 8 مرات على ساعات. الشغل
 * عنّا كتابتين بسكليت فما في مشكلة، بس أي إشي بطيء بينزل بعد الرد.
 */
export async function POST(request: Request) {
  const raw = await request.text();

  const verified = verifyShad1(
    raw,
    request.headers.get("x-shad1-timestamp") ?? "",
    request.headers.get("x-shad1-signature") ?? "",
    process.env.SHAD1_WEBHOOK_SECRET ?? ""
  );

  if (!verified.ok) {
    // 🔒 السبب ما بينرجع للطالب — مين بيحاول يخمّن توقيع ما بيستاهل
    // تلميح. بينزل باللوج وبس.
    console.warn(`[shad1] إشعار مرفوض: ${verified.why}`);
    return new NextResponse(null, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    // موقّع وما بينتحلّل: الإعادة ما بتصلّحه، فالرد نجاح عشان ما
    // يضلوا يعيدوا — واللوج بيحمل الأثر.
    console.warn("[shad1] إشعار موقّع بس جسمه مش JSON");
    return NextResponse.json({ received: true, ignored: "جسم مش JSON" });
  }

  const event = readShad1Event(body);
  if (!event) {
    return NextResponse.json({ received: true, ignored: "بلا معرّف إشعار" });
  }

  const result = applyEvent("shad1", event, raw);
  return NextResponse.json({ received: true, result });
}

/** شدوان ما بتعمل فحص GET، بس رد واضح أحسن من 404 وقت الإعداد. */
export async function GET() {
  return NextResponse.json({ ok: true, endpoint: "shad1" });
}
