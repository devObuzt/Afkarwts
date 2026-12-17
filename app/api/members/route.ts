import { requireApi } from "@/app/lib/users/current";
import { NextResponse } from "next/server";
import "@/app/lib/scheduler";
import { createMember, findMemberByPhone, listMembers, normalizeImportPhone } from "@/app/lib/db";

export const runtime = "nodejs";

export async function GET() {
  const auth = await requireApi("people.view");
  if (!auth.ok) {
    return auth.response;
  }

  return NextResponse.json({ members: listMembers() });
}

export async function POST(request: Request) {
  const auth = await requireApi("people.edit");
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const body = (await request.json()) as {
      name?: string;
      phone?: string;
      notes?: string;
      /**
       * الرقم موجود خلص؟ رجّعيه بدل ما ترمي خطأ.
       *
       * 🔑 **من لوحة الواتساب «موجود» مش غلط — هو الجواب.** اللي بيضيف
       * جهة اتصال وهو بالإنبوكس بدّه يوصل لمحادثتها؛ ولو رجّعنا
       * `UNIQUE constraint failed` كان بيقرا «ما زبطت» وبيروح يدوّر
       * عليها بالإيد. شاشة `/new/people` ما بتبعت العلم، فسلوكها ما
       * تغيّر.
       */
      reuse?: boolean;
    };

    /*
     * 🔑 **الرقم بالشكل اللي الناس بتكتبه فيه.** `normalizePhone` بترفض
     * `0521234567` وبتطلب `+972…` — وهاد منطقي لطلب جاي من منظومة، مش
     * لواحد قاعد بالإنبوكس بيكتب رقم من ورقة. `normalizeImportPhone`
     * هي نفس الدالة اللي بياخد فيها الاستيراد وضمّ المسار الرقم
     * المكتوب بالإيد، فالسلوك واحد بكل المداخل اليدوية.
     *
     * محصورة بـ`reuse` عمداً: شاشة `/new/people` بتقول بالخانة نفسها
     * «+972 5X XXX XXXX»، فعقدها معلن وما منغيّره من هون.
     */
    const typed = body.reuse ? normalizeImportPhone(body.phone ?? "") || (body.phone ?? "") : (body.phone ?? "");

    if (body.reuse) {
      const already = findMemberByPhone(typed);
      if (already) {
        return NextResponse.json({ member: already, existed: true });
      }
    }

    const member = createMember({
      name: body.name ?? "",
      phone: typed,
      notes: body.notes ?? ""
    });

    return NextResponse.json({ member, existed: false }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create member.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

