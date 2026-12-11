import { requireApi } from "@/app/lib/users/current";
import { can } from "@/app/lib/users/permissions";
import { NextResponse } from "next/server";
import { getGroup, listGroupMembers, listGroups } from "@/app/lib/db";
import { getJourney } from "@/app/lib/journeys/store";
import { joinMembers, pathActions, planRows, type Decision, type JoinInput } from "@/app/lib/journeys/join";

export const runtime = "nodejs";

/**
 * 🔒 **تشغيل مسار ≠ الصلاحية على المنتسبين.** الضمّ بيفتّش بالتلفون على
 * كل جدول المنتسبين وبيرجّع اسم ومدينة صاحب الرقم — يعني بيقدر يُستعمل
 * كدليل أرقام. ومرافِقة بلا `people.all` بتشوف اللي مربوطين فيها وبس،
 * فنفس قاعدة قائمة «مين» و«الإرسال الجماعي» بتنطبق هون.
 */
function allowed(user: { role: string; permissions: string[] }, writing: boolean) {
  if (!can(user, "people.view")) {
    return "هاي القائمة فيها أسماء المنتسبات وأرقامهن.";
  }
  if (!can(user, "people.all")) {
    return "ضمّ منتسبين لمسار لمين بيشوف كل أعضاء النادي — إنتِ بتشوفي منتسباتك بس.";
  }
  // والكتابة بتعمل منتسب جديد، وبتعدّل اسم ومدينة منتسب موجود،
  // وبتغيّر عضوية المجموعة — هاي `people.edit` مش `journeys.manage`.
  if (writing && !can(user, "people.edit")) {
    return "الضمّ بيعمل منتسبين وبيعدّل بياناتهم — بدّه صلاحية تعديل المنتسبين.";
  }
  return null;
}

function parseId(id: string) {
  const value = Number(id);
  return Number.isInteger(value) && value > 0 ? value : null;
}

type Body = {
  /** معاينة بس، بلا أي كتابة. */
  preview?: boolean;
  rows?: Array<{ name?: string; phone?: string; city?: string; decision?: Decision }>;
  /** بدل الصفوف: كل مين بمجموعة. */
  groupId?: number;
  steps?: number[];
  formLink?: boolean;
};

/** مجموعة كمصدر صفوف — الاسم والرقم والمدينة زي ما هنّي. */
function rowsFromGroup(groupId: number): JoinInput[] {
  return listGroupMembers(groupId).map((member) => ({
    name: member.name,
    phone: member.phone,
    city: member.city
  }));
}

/** المجموعات المتاحة كمصدر — بلا مجموعة المسار نفسها. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApi("journeys.manage");
  if (!auth.ok) {
    return auth.response;
  }

  const denied = allowed(auth.user, false);
  if (denied) {
    return NextResponse.json({ error: denied }, { status: 403 });
  }

  const journeyId = parseId((await params).id);
  const journey = journeyId ? getJourney(journeyId) : null;
  if (!journey) {
    return NextResponse.json({ error: "المسار مش موجود." }, { status: 404 });
  }

  return NextResponse.json({
    actions: pathActions(journeyId as number),
    groups: listGroups()
      .filter((group) => group.id !== journey.groupId)
      .map((group) => ({ id: group.id, name: group.name, count: group.memberCount }))
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApi("journeys.manage");
  if (!auth.ok) {
    return auth.response;
  }

  const journeyId = parseId((await params).id);
  const journey = journeyId ? getJourney(journeyId) : null;
  if (!journeyId || !journey) {
    return NextResponse.json({ error: "المسار مش موجود." }, { status: 404 });
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "الطلب مش مقروء." }, { status: 400 });
  }

  const denied = allowed(auth.user, !body.preview);
  if (denied) {
    return NextResponse.json({ error: denied }, { status: 403 });
  }

  let rows: Array<JoinInput & { decision?: Decision }>;
  if (body.groupId) {
    if (!getGroup(body.groupId)) {
      return NextResponse.json({ error: "المجموعة مش موجودة." }, { status: 404 });
    }
    rows = rowsFromGroup(body.groupId);
  } else {
    rows = (body.rows ?? []).map((row) => ({
      name: row.name ?? "",
      phone: row.phone ?? "",
      city: row.city ?? "",
      decision: row.decision
    }));
  }

  if (!rows.length) {
    return NextResponse.json({ error: "ما في ولا صف." }, { status: 400 });
  }

  // 🔑 **المعاينة ما بتكتب ولا حرف.** نفس حساب الخطة اللي بينفّذ عليه
  // الإرسال، فاللي بتشوفه بالشاشة هو اللي رح يصير — مش تقدير تاني.
  if (body.preview) {
    return NextResponse.json({
      rows: planRows(journeyId, rows),
      actions: pathActions(journeyId)
    });
  }

  const result = joinMembers(journeyId, {
    rows,
    steps: (body.steps ?? []).map(Number).filter((id) => Number.isInteger(id) && id > 0),
    formLink: body.formLink !== false
  });

  return NextResponse.json(result);
}
