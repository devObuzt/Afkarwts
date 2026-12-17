import { NextResponse } from "next/server";
import { requireApi } from "@/app/lib/users/current";
import { can } from "@/app/lib/users/permissions";
import { recordAction } from "@/app/lib/users/audit";
import { getMember } from "@/app/lib/db";
import { hebrewNameFor } from "@/app/lib/forms/hebrew-name";
import { paymentCandidates } from "@/app/lib/members/payment-match";
import { convertToMember } from "@/app/lib/members/convert";
import { productsForClient } from "@/app/lib/members/products";
import { listOpenCleanPaths } from "@/app/lib/journeys/clean-path";

export const runtime = "nodejs";

/** مجموعة الدفعة إذا كانت فعلاً دفعة كلين مفتوحة، وإلا `null`. */
function cleanGroupFor(groupId: number | null | undefined) {
  if (!groupId) {
    return null;
  }
  return listOpenCleanPaths().some((path) => path.groupId === Number(groupId)) ? Number(groupId) : null;
}

/** كل اللي بيلزم البوب-أب: الاسم المقترح، احتمالات الدفع، والمنتجات. */
export async function GET(request: Request) {
  const auth = await requireApi("people.edit");
  if (!auth.ok) {
    return auth.response;
  }

  const member = getMember(Number(new URL(request.url).searchParams.get("memberId")));
  if (!member) {
    return NextResponse.json({ error: "هذا الشخص غير موجود." }, { status: 404 });
  }

  // 🔒 الدفعات دخل أفكار. المدرّبة إلها `people.edit` وما إلها
  // `income.view` — فبتقدر تحوّل، بس ما بتشوف مبالغ وأسماء زبائن من
  // دفتر الحسابات. اللي ما إلو الصلاحية بياخد لائحة فاضية مش خطأ.
  const maySeeIncome = can(auth.user, "income.view");

  return NextResponse.json({
    maySeeIncome,
    member: {
      id: member.id,
      name: member.name,
      phone: member.phone,
      stage: member.stage,
      // المحفوظ بيغلب الاقتراح — الأدمن صحّحه مرة، ما منرجع نخمّن فوقه.
      hebrewName: member.hebrewName || hebrewNameFor(member.name)
    },
    payments: maySeeIncome ? paymentCandidates(member) : [],
    products: productsForClient(),
    // دفعات كلين المفتوحة — البوب-أب بيعرضهن لما تنختار خدمة فيها
    // أسبوع كلين، فما بدّه طلب تاني بنص المسار.
    cleanPaths: listOpenCleanPaths()
  });
}

export async function POST(request: Request) {
  const auth = await requireApi("people.edit");
  if (!auth.ok) {
    return auth.response;
  }

  const body = (await request.json().catch(() => ({}))) as {
    memberId?: number;
    name?: string;
    hebrewName?: string;
    paid?: boolean;
    method?: number | null;
    paymentId?: number | null;
    products?: string[];
    /** مجموعة دفعة كلين اللي انختارت — أو لا شيء. */
    cleanGroupId?: number | null;
  };

  const result = convertToMember(
    {
      memberId: Number(body.memberId),
      name: body.name ?? "",
      hebrewName: body.hebrewName ?? "",
      paid: Boolean(body.paid),
      method: body.method ?? null,
      paymentId: body.paymentId ?? null,
      products: Array.isArray(body.products) ? body.products : [],
      // 🔒 الدفعة لازم تكون **مفتوحة وتبع كلين** — بينفحص هون مش
      // بالشاشة. مجموعة أي مسار تاني، أو دفعة خلصت، كانت بتدخل
      // المنتسبة لمكان ما حدا بيبعت منه ولا بيقرا استمارته.
      cleanGroupId: cleanGroupFor(body.cleanGroupId),
      // من الجلسة، مش من الحمولة.
      mayLinkPayment: can(auth.user, "income.view")
    },
    auth.user.id
  );

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  recordAction({
    userId: auth.user.id,
    actor: auth.user.name,
    action: "member.convert",
    subjectType: "member",
    subjectId: result.member.id,
    subjectLabel: `${result.member.name} · ${result.member.phone}`,
    detail: [
      result.labels.join(" + "),
      body.paid ? "دافع" : "غير دافع",
      result.linkedPayment ? "وانربطت دفعة من مورنينج" : "",
      result.cleanPath ? `دفعة ${result.cleanPath}` : "",
      result.marked.length ? `وانعلّم بالتقرير: ${result.marked.join(" + ")}` : ""
    ]
      .filter(Boolean)
      .join(" · ")
  });

  return NextResponse.json(result);
}
