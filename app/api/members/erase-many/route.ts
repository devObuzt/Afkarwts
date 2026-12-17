import { NextResponse } from "next/server";
import { recordAction } from "@/app/lib/users/audit";
import { requireApi } from "@/app/lib/users/current";
import { ERASE_MANY_LIMIT, eraseImpact, eraseMany } from "@/app/lib/members/erase-many";

export const runtime = "nodejs";

type Body = {
  ids?: number[];
  /** بلاها معاينة. نفس منطق `--go` بأدوات المكتبة. */
  go?: boolean;
  /** يمحي اللي معه دفعة أو مسار شغّال كمان. */
  force?: boolean;
};

/**
 * حذف جهات اتصال بالجملة.
 *
 * 🔑 **بلا `go` ما بينمحي إشي** — بترجّع شو رح ينضيع لكل واحد عشان
 * الشاشة تعرضه. الكبسة التانية بس هي اللي بتمحي، وبتشتغل على نفس
 * اللائحة اللي انعرضت.
 */
export async function POST(request: Request) {
  const auth = await requireApi("people.delete");
  if (!auth.ok) {
    return auth.response;
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "الطلب مش مقروء." }, { status: 400 });
  }

  const ids = [...new Set((body.ids ?? []).map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  if (!ids.length) {
    return NextResponse.json({ error: "ما في ولا واحد مختار." }, { status: 400 });
  }
  if (ids.length > ERASE_MANY_LIMIT) {
    return NextResponse.json(
      { error: `أكثر من ${ERASE_MANY_LIMIT} بالمرة الوحدة — قسّمهن.` },
      { status: 400 }
    );
  }

  if (!body.go) {
    return NextResponse.json({
      preview: ids.map((id) => eraseImpact(id)).filter((row) => row !== null)
    });
  }

  const result = eraseMany(ids, { force: Boolean(body.force) });

  // سطر لكل واحد: الصف انمحى، فاللوج هو المطرح الوحيد اللي بيضل فيه
  // اسمها — ونفس شكل `member.delete` تبع الحذف الفردي عشان يتقروا سوا.
  for (const row of result.deleted) {
    recordAction({
      userId: auth.user.id,
      actor: auth.user.name,
      action: "member.delete",
      subjectType: "member",
      subjectId: row.id,
      subjectLabel: `${row.name || "بلا اسم"} · ${row.phone}`,
      detail: [
        `رسائل: ${row.messages}`,
        row.files ? `ملفات: ${row.files}` : "",
        row.payments ? `دفعات فُكّ ربطها: ${row.payments}` : "",
        body.force ? "بالجملة · بتجاوز الحارس" : "بالجملة"
      ]
        .filter(Boolean)
        .join(" · ")
    });
  }

  return NextResponse.json(result);
}
