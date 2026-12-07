import { NextResponse } from "next/server";
import { requireApi } from "@/app/lib/users/current";
import { can } from "@/app/lib/users/permissions";
import { recordAction } from "@/app/lib/users/audit";
import { isCarrierKey, type CarrierKey } from "@/app/lib/delivery/carriers";
import { deliveryChecks, deliveryPlan, sendToCarriers } from "@/app/lib/delivery/send";

export const runtime = "nodejs";

/**
 * 🔒 **نفس حدّ ملف الوورد، مش أوطى منه.**
 *
 * تنزيل قائمة التوصيل محروس بـ`journeys.view` + `people.health`،
 * وتعليل الكود هناك إنّ القائمة «بتحمل أسماء وبلاد وتلفونات دفعة
 * كاملة، فما هي ملف أرخص». الإرسال بياخد **نفس** البيانات وبيطلّعها
 * لشركة برّا — فحدّه ما بيقدر يكون أوطى. والإرسال نفسه بدّه كمان
 * `journeys.manage`: هو تشغيل على الدفعة مش قراءة.
 */
async function gate(write: boolean) {
  const seesCohort = await requireApi("journeys.view");
  if (!seesCohort.ok) {
    return seesCohort;
  }
  const auth = await requireApi("people.health");
  if (!auth.ok) {
    return auth;
  }
  if (write && !can(auth.user, "journeys.manage")) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: "الإرسال بدّه صلاحية «إدارة المسارات»." }, { status: 403 })
    };
  }
  return auth;
}

/** المعاينة: شو رح ينبعت ولمين، ومين موقوف وليش. بلا أي اتصال. */
export async function GET(request: Request) {
  const auth = await gate(false);
  if (!auth.ok) {
    return auth.response;
  }

  const query = new URL(request.url).searchParams;
  const formId = Number(query.get("formId"));
  if (!Number.isFinite(formId)) {
    return NextResponse.json({ error: "استمارة غير معروفة." }, { status: 400 });
  }

  const plan = deliveryPlan(formId);
  if (!plan) {
    return NextResponse.json({ error: "الاستمارة غير موجودة." }, { status: 404 });
  }

  // فحص الربط اختياري: بيفتح اتصال على كل شركة، فما بينعمل مع كل فتحة
  // للنافذة.
  const checks = query.get("check") === "1" ? await deliveryChecks() : null;

  return NextResponse.json({
    formName: plan.formName,
    groupName: plan.groupName,
    carriers: plan.carriers.map((carrier) => ({
      key: carrier.key,
      label: carrier.label,
      regions: carrier.regions,
      configured: carrier.configured,
      env: carrier.env,
      ready: carrier.ready.length,
      done: carrier.done.length,
      unresolved: carrier.unresolved.map((parcel) => ({
        name: parcel.name,
        town: parcel.town,
        orderId: parcel.orderId
      })),
      tally: carrier.tally,
      statuses: carrier.statuses
    })),
    blocked: plan.blocked.map((row) => ({
      name: row.parcel.name,
      town: row.parcel.town,
      problems: row.problems
    })),
    warnings: plan.warnings,
    checks
  });
}

export async function POST(request: Request) {
  const auth = await gate(true);
  if (!auth.ok) {
    return auth.response;
  }

  const body = (await request.json().catch(() => ({}))) as { formId?: unknown; carriers?: unknown; go?: unknown };
  const formId = Number(body.formId);
  if (!Number.isFinite(formId)) {
    return NextResponse.json({ error: "استمارة غير معروفة." }, { status: 400 });
  }

  const carriers = Array.isArray(body.carriers)
    ? [...new Set(body.carriers.filter((key): key is CarrierKey => typeof key === "string" && isCarrierKey(key)))]
    : [];

  if (carriers.length === 0) {
    return NextResponse.json({ error: "اختاري شركة توصيل واحدة عالأقل." }, { status: 400 });
  }

  // 🔑 بلا `go` ولا شي بينبعت. الكبسة الأولى معاينة دايماً.
  if (body.go !== true) {
    return NextResponse.json({ error: "المعاينة بس — الإرسال بدّه تأكيد." }, { status: 400 });
  }

  const outcomes = await sendToCarriers({ formId, carriers, userId: auth.user.id });

  recordAction({
    userId: auth.user.id,
    actor: auth.user.name,
    action: "delivery.send",
    subjectType: "form",
    subjectId: formId,
    detail: outcomes
      .map(
        (one) =>
          `${one.label}: ${one.sent} انبعتت` +
          (one.duplicates ? ` · ${one.duplicates} كانت مبعوتة` : "") +
          (one.failed.length ? ` · ${one.failed.length} فشلت` : "")
      )
      .join(" | ")
  });

  return NextResponse.json({ outcomes });
}
