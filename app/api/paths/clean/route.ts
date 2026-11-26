import { NextResponse } from "next/server";

import { requireApi } from "@/app/lib/users/current";
import { recordAction } from "@/app/lib/users/audit";
import { cleanPathName, isStartDate, listOpenCleanPaths, openCleanPath } from "@/app/lib/journeys/clean-path";

export const runtime = "nodejs";

/**
 * دفعات كلين المفتوحة — بتنعرض وقت تحويل منتسبة، وبشاشة المسارات.
 *
 * 🔒 `people.edit` مش `journeys.manage`: المدرّبة اللي بتحوّل منتسبة
 * لازم تشوف الدفعات لتختار منهن، وما إلها تفتح دفعة.
 */
export async function GET() {
  const auth = await requireApi("people.edit");
  if (!auth.ok) {
    return auth.response;
  }

  return NextResponse.json({ paths: listOpenCleanPaths() });
}

export async function POST(request: Request) {
  const auth = await requireApi("journeys.manage");
  if (!auth.ok) {
    return auth.response;
  }

  const body = (await request.json().catch(() => ({}))) as { startDate?: string };
  const startDate = (body.startDate ?? "").trim();

  // الرسالة بتقول **ليش** مش «تاريخ غلط»: اللي بيكبس عارف التاريخ اللي
  // بدّه، واللي ما بيعرفه إنّ كلين بيبلش الأحد.
  if (!isStartDate(startDate)) {
    return NextResponse.json(
      { error: "تاريخ البداية لازم يكون يوم أحد — مسار كلين بيبلش الأحد دايماً." },
      { status: 400 }
    );
  }

  const result = openCleanPath({ startDate });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  recordAction({
    userId: auth.user.id,
    actor: auth.user.name,
    action: "journey.create",
    subjectType: "journey",
    subjectId: result.journeyId,
    subjectLabel: result.name,
    detail: `دفعة كلين انفتحت — بداية ${startDate} · مرساة ${result.anchorDate} · مجموعة ${result.groupId} · استمارة ${result.formId}`
  });

  return NextResponse.json({
    ok: true,
    journeyId: result.journeyId,
    groupId: result.groupId,
    formId: result.formId,
    token: result.token,
    name: cleanPathName(startDate),
    anchorDate: result.anchorDate
  });
}
