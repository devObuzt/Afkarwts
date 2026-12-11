import { NextResponse } from "next/server";
import { recordAction } from "@/app/lib/users/audit";
import { requireApi } from "@/app/lib/users/current";
import { can } from "@/app/lib/users/permissions";
import { CARRIERS, isCarrierKey, type CarrierKey } from "@/app/lib/delivery/carriers";
import { carrierOfTown, setTownCarrier } from "@/app/lib/delivery/town-carrier";

export const runtime = "nodejs";

const label = (key: string | null) => (key === null ? "بلا شركة" : CARRIERS[key as CarrierKey].label);

/**
 * وسام بيحدّد شركة التوصيل لبلد.
 *
 * 🔒 **نفس حدّ الإرسال، مش حدّ تعديل خانة.** هاد مش تصحيح بتقرير —
 * هو قرار بيوجّه شحنات حقيقية لشركة حقيقية وبيفكّ الوقفة عن طلبيات
 * موقوفة، فبياخد حرّاس `/api/delivery` نفسهن.
 */
export async function POST(request: Request) {
  const seesCohort = await requireApi("journeys.view");
  if (!seesCohort.ok) {
    return seesCohort.response;
  }
  const auth = await requireApi("people.health");
  if (!auth.ok) {
    return auth.response;
  }
  if (!can(auth.user, "journeys.manage")) {
    return NextResponse.json({ error: "تحديد شركة التوصيل بدّه صلاحية «إدارة المسارات»." }, { status: 403 });
  }

  let body: { town?: string; carrier?: string | null };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "الطلب مش مقروء." }, { status: 400 });
  }

  const town = (body.town ?? "").trim();
  if (!town) {
    return NextResponse.json({ error: "بلا بلد." }, { status: 400 });
  }

  const value = body.carrier ?? null;
  if (value !== null && !isCarrierKey(value)) {
    return NextResponse.json({ error: "شركة غير معروفة." }, { status: 400 });
  }

  const before = carrierOfTown([town]);
  const result = setTownCarrier(town, value, auth.user.name);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  // 🔑 **قرار بيوجّه شحنات بينكتب بالسجل، زي الإرسال نفسه.** بلاه،
  // بلد بتبدّل شركتها وما بيضل أثر لمين بدّلها ولا إيمتى — ووقت
  // يوصل صندوق بالمكان الغلط، التحقيق بيبلّش من الصفر.
  recordAction({
    userId: auth.user.id,
    actor: auth.user.name,
    action: "delivery.town_carrier",
    subjectType: "town",
    subjectLabel: town,
    detail: `${label(before)} ← ${label(result.carrier)}`
  });

  return NextResponse.json({ ok: true, carrier: result.carrier });
}
