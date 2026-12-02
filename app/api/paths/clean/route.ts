import { NextResponse } from "next/server";

import { requireApi } from "@/app/lib/users/current";
import { can } from "@/app/lib/users/permissions";
import { recordAction } from "@/app/lib/users/audit";
import {
  isStartDate,
  listCleanOptions,
  listOpenCleanPaths,
  openCleanPath
} from "@/app/lib/journeys/clean-path";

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

  // الدفعات المفتوحة للتحويل — وهاد اللي بدّه `people.edit`.
  //
  // 🔒 **واللي ينتخب وقت فتح دفعة بينزّل لصاحب `journeys.manage` وبس.**
  // اللائحة فيها توكنات كل الاستمارات وأسماء كل مجموعات الدفعات، والمدرّبة
  // اللي بتحوّل منتسبة ما إلها شغل فيهن — وما بتقدر تفتح دفعة أصلاً.
  const options = can(auth.user, "journeys.manage") ? listCleanOptions() : {};
  return NextResponse.json({ paths: listOpenCleanPaths(), ...options });
}

export async function POST(request: Request) {
  const auth = await requireApi("journeys.manage");
  if (!auth.ok) {
    return auth.response;
  }

  const body = (await request.json().catch(() => ({}))) as {
    startDate?: string;
    groupId?: number | string | null;
    formId?: number | string | null;
  };
  const startDate = (body.startDate ?? "").trim();

  // الرسالة بتقول **ليش** مش «تاريخ غلط»: اللي بيكبس عارف التاريخ اللي
  // بدّه، واللي ما بيعرفه إنّ كلين بيبلش الأحد.
  if (!isStartDate(startDate)) {
    return NextResponse.json(
      { error: "تاريخ البداية لازم يكون يوم أحد — مسار كلين بيبلش الأحد دايماً." },
      { status: 400 }
    );
  }

  const result = openCleanPath({
    startDate,
    groupId: body.groupId ?? null,
    formId: body.formId ?? null,
    // نقل استمارة بين مجموعات شغلة استمارات — بتتقرّر هون مش جوّا المسار.
    mayMoveForm: can(auth.user, "forms.manage")
  });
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
    // 🔑 السجل بيقول **موجودة ولا جديدة**: «مجموعة 21» لحالها ما بيفرّق
    // بين دفعة انفتحت من الصفر ودفعة انربطت بمجموعة فيها ٤٤ منتسبة.
    detail:
      `دفعة كلين انفتحت — بداية ${startDate} · مرساة ${result.anchorDate}` +
      ` · مجموعة ${result.groupId} (${result.reusedGroup ? "موجودة" : "جديدة"})` +
      ` · استمارة ${result.formId} (${result.reusedForm ? "موجودة" : "جديدة"})` +
      (result.movedForm ? " · الاستمارة انحوّلت لمجموعة الدفعة" : "")
  });

  return NextResponse.json({
    ok: true,
    journeyId: result.journeyId,
    groupId: result.groupId,
    formId: result.formId,
    token: result.token,
    name: result.name,
    anchorDate: result.anchorDate,
    reusedGroup: result.reusedGroup,
    reusedForm: result.reusedForm,
    movedForm: result.movedForm
  });
}
