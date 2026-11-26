import { requireApi } from "@/app/lib/users/current";
import { NextResponse } from "next/server";
import { createMessage, getMember, updateMessageStatus } from "@/app/lib/db";
import { fillNameToken, renderTemplateBody, sendWhatsAppTemplate } from "@/app/lib/whatsapp";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const auth = await requireApi("messages.send");
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const body = (await request.json()) as {
      memberId?: number;
      templateName?: string;
      templateLanguage?: string;
      bodyParams?: string[];
      bodyPreview?: string;
      /**
       * قيم أزرار الرابط المتغيّرة — زي توكن استمارة الدفعة.
       *
       * 🔴 **بلاها ميتا بترفض الرسالة كلها** برسالة «بارامتر ناقص»
       * (#132000) ما بتذكر الأزرار أبداً، فاللي بيقرا الخطأ بيدوّر
       * ببارامترات النص. `clean_form_link` أول قالب عنا فيه زر رابط
       * متغيّر غير زر الهسرة — وهو اللي كشف إنّ هاد المسار ما كان
       * يبعتهن.
       */
      urlButtonParams?: string[];
    };
    const memberId = Number(body.memberId);

    if (!Number.isInteger(memberId)) {
      return NextResponse.json({ error: "Invalid member id." }, { status: 400 });
    }

    const member = getMember(memberId);
    if (!member) {
      return NextResponse.json({ error: "Member not found." }, { status: 404 });
    }

    const bodyParams = (body.bodyParams ?? []).map((param) => String(param));
    const storedBody =
      body.bodyPreview?.trim() ||
      (body.templateName ? `Template: ${body.templateName}` : "Template message");

    const pending = createMessage({
      memberId,
      direction: "outgoing",
      body: renderTemplateBody(storedBody, fillNameToken(bodyParams, member)),
      status: "pending",
      sendKey: storedBody
    });

    try {
      const result = await sendWhatsAppTemplate(member, {
        name: body.templateName,
        language: body.templateLanguage,
        bodyParams,
        urlButtonParams: (body.urlButtonParams ?? []).map((param) => String(param))
      });
      const message = updateMessageStatus(pending.id, {
        status: "accepted",
        whatsappMessageId: result.messageId
      });
      return NextResponse.json({ message });
    } catch (error) {
      const message = updateMessageStatus(pending.id, {
        status: "failed",
        error: error instanceof Error ? error.message : "WhatsApp template send failed."
      });
      return NextResponse.json({ message, error: message.error }, { status: 502 });
    }
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
}
