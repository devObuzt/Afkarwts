import { NextResponse } from "next/server";
import { applyEvent, readRoadfnEvent, timingSafeEqual } from "@/app/lib/delivery/inbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * مستلم إشعارات رود فينيتي.
 *
 * عنوانه عندهم: `https://www.afkarheartbeat.com/api/webhook/delivery/roadfn`
 * (بينحطّ بإعدادات Webhook بحساب التاجر — ما إلهم API لتسجيله.)
 *
 * 🔴 **ولا توقيع HMAC ولا معرّف تسليم.** دليلهم بيقول نصّاً: «لا يرسل
 * النظام حاليًا توقيع HMAC أو معرف تسليم مستقل. لا تتحقق من توقيع غير
 * موجود». فالحراسة الوحيدة مفتاح `X-API-Key` إحنا بنحطّه بلوحتهم.
 *
 * ⚠️ **وهاد أضعف من توقيع**: بيثبت إنّ الطالب يعرف المفتاح، بس ما
 * بيثبت إنّ الجسم ما انغيّر بالطريق. مقبول هون لإنّ الإشعار بيحدّث
 * حالة توصيل وبس — ما بيعمل شحنة ولا بيحرّك مصاري. والمفتاح لازم
 * يكون طويل وعشوائي، والمقارنة بوقت ثابت عشان ما ينكشف حرف حرف.
 *
 * 🔴 **وبيعيدوا بلا حد نهائي** (5 ثم 10 ثم 15… لـ60 دقيقة). فأي رد
 * غير 2xx على إشعار ما بتصلّحه الإعادة = إشعار بيدقّ علينا للأبد.
 * لهيك الجسم المش صالح بيرد نجاح مع سبب، مش خطأ.
 */
export async function POST(request: Request) {
  const expected = process.env.ROADFN_WEBHOOK_KEY ?? "";
  if (!expected) {
    console.warn("[roadfn] إشعار وصل والمفتاح مش مركّب");
    return new NextResponse(null, { status: 503 });
  }

  const given = request.headers.get("x-api-key") ?? "";
  if (!timingSafeEqual(given, expected)) {
    console.warn("[roadfn] إشعار بمفتاح غلط");
    return new NextResponse(null, { status: 401 });
  }

  const raw = await request.text();

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    console.warn("[roadfn] جسم مش JSON");
    return NextResponse.json({ received: true, ignored: "جسم مش JSON" });
  }

  const event = readRoadfnEvent(body);
  if (!event) {
    return NextResponse.json({ received: true, ignored: "بلا حدث أو بلا شحنة" });
  }

  const result = applyEvent("roadfn", event, raw);
  return NextResponse.json({ received: true, result });
}

export async function GET() {
  return NextResponse.json({ ok: true, endpoint: "roadfn" });
}
