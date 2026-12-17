import { requireApi } from "@/app/lib/users/current";
import { can } from "@/app/lib/users/permissions";
import { NextResponse } from "next/server";
import { getGroup, listGroupMembers, listGroups } from "@/app/lib/db";
import { getJourney } from "@/app/lib/journeys/store";
import { joinMembers, pathActions, planRows, type Decision, type JoinInput } from "@/app/lib/journeys/join";
import { convertJoined, singleContext, type JoinConvert } from "@/app/lib/journeys/join-convert";
import { recordAction } from "@/app/lib/users/audit";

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
  /**
   * التحويل لمنتسب بنفس الطلب — **للواحد وبس**.
   *
   * 🔑 طلب وسام (17.12): «لما بدي أضيف منتسب، كل القواعد الموجودة
   * حالياً، بالإضافة للموجود بتحويل المنتسب من الواتساب». يعني نفس
   * شاشتَي الدفع والمنتَج اللي بـ`ConvertToMember` بتصيرا جزء من
   * الضمّ، فما بيضل الواحد يضيف هون وبعدين يدوّر على محادثته ليحوّله.
   *
   * ⚠️ **بالدفعة ما بينعمل.** الدفع والمنتَج قرار عن إنسان واحد —
   * تطبيق نفس الدفعة على أربعين سطر بيكتب أربعين كذبة بالدفتر.
   */
  convert?: JoinConvert;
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
  // التحويل للواحد وبس — مجموعة أو لصق قائمة ما بيمرّقوا شاشة الدفع.
  const single = !body.groupId && rows.length === 1 ? rows[0] : null;

  if (body.preview) {
    return NextResponse.json({
      rows: planRows(journeyId, rows),
      actions: pathActions(journeyId),
      single: single ? singleContext(single, can(auth.user, "income.view")) : null
    });
  }

  const result = joinMembers(journeyId, {
    rows,
    steps: (body.steps ?? []).map(Number).filter((id) => Number.isInteger(id) && id > 0),
    formLink: body.formLink !== false
  });

  /*
   * التحويل بعد الضمّ، مش قبله: المنتسب الجديد ما بيصير إله معرّف
   * إلا بعد `joinMembers`.
   *
   * 🔑 **الاسم بيجي من القاعدة مش من الطلب.** الضمّ خلص قرّر شو بيصير
   * بالاسم (خلّي القديم / الجديد محلّه / الاتنين) — ولو بعتنا الاسم
   * المكتوب بالشاشة هون، كان التحويل بيكتب فوق قرار «خلّي القديم»
   * بصمت.
   */
  const converted =
    single && single.decision !== "skip"
      ? convertJoined(
          {
            phone: single.phone,
            convert: body.convert,
            // من الجلسة، مش من الحمولة.
            mayLinkPayment: can(auth.user, "income.view"),
            groupId: journey.groupId
          },
          auth.user.id
        )
      : null;

  if (converted) {
    if (converted.ok) {
      recordAction({
        userId: auth.user.id,
        actor: auth.user.name,
        action: "member.convert",
        subjectType: "member",
        subjectId: converted.member.id,
        subjectLabel: `${converted.member.name} · ${converted.member.phone}`,
        detail: [
          converted.labels.join(" + "),
          body.convert?.paid ? "دافع" : "غير دافع",
          converted.linkedPayment ? "وانربطت دفعة من مورنينج" : "",
          converted.marked.length ? `وانعلّم بالتقرير: ${converted.marked.join(" + ")}` : "",
          `بالضمّ على مسار ${journeyId}`
        ]
          .filter(Boolean)
          .join(" · ")
      });
    }

    return NextResponse.json({
      ...result,
      // الضمّ نجح حتى لو التحويل فشل — والشاشة بتقول الاتنين بدل ما
      // تعلن نجاح ناقص.
      converted: converted.ok
        ? {
            labels: converted.labels,
            linkedPayment: converted.linkedPayment,
            // 🔴 كانت ناقصة: الشاشة بتقرا `.marked.length` فبتنهار شاشة
            // «خلصنا» على `undefined`. انكشفت بالفحص المحلي — النافذة
            // كانت تختفي بعد التطبيق وأنا حاسبها انسكّرت لحالها.
            marked: converted.marked
          }
        : null,
      convertError: converted.ok ? null : converted.error
    });
  }

  return NextResponse.json(result);
}
