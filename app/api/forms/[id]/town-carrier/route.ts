import { NextResponse } from "next/server";
import { requireApi } from "@/app/lib/users/current";
import { can } from "@/app/lib/users/permissions";
import { isCarrierKey } from "@/app/lib/delivery/carriers";
import { setTownCarrier } from "@/app/lib/delivery/town-carrier";

export const runtime = "nodejs";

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

  const result = setTownCarrier(town, value);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  return NextResponse.json({ ok: true, carrier: result.carrier });
}
