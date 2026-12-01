import { recordAction } from "@/app/lib/users/audit";
import { requireApi } from "@/app/lib/users/current";
import { NextResponse } from "next/server";
import { createMessage, getMember, updateMessageStatus } from "@/app/lib/db";
import { sendWhatsAppText } from "@/app/lib/whatsapp";
import { sendToApp } from "@/app/lib/afkar-app/chat";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const auth = await requireApi("messages.send");
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const body = (await request.json()) as { memberId?: number; text?: string; channel?: string };
    const memberId = Number(body.memberId);
    const text = body.text?.trim() ?? "";

    if (!Number.isInteger(memberId)) {
      return NextResponse.json({ error: "Invalid member id." }, { status: 400 });
    }

    if (!text) {
      return NextResponse.json({ error: "Message text is required." }, { status: 400 });
    }

    const member = getMember(memberId);
    if (!member) {
      return NextResponse.json({ error: "Member not found." }, { status: 404 });
    }

    // الرد بالتطبيق: بلا نافذة ٢٤ ساعة، بيوصلها بالشات وبـPush.
    if (body.channel === "app") {
      const sent = await sendToApp(auth.user, { memberId, kind: "text", text });
      recordAction({
        userId: auth.user.id, actor: auth.user.name, action: "message.send", subjectType: "member",
        subjectId: memberId, subjectLabel: member.name, detail: `[آب] ${text.slice(0, 150)}`
      });
      return sent.ok
        ? NextResponse.json({ message: { id: sent.messageId } })
        : NextResponse.json({ error: sent.error }, { status: 502 });
    }

    const pending = createMessage({
      memberId,
      direction: "outgoing",
      body: text,
      status: "pending"
    });

    try {
      const whatsappMessageId = await sendWhatsAppText(member, text);
      const message = updateMessageStatus(pending.id, {
        status: "accepted",
        whatsappMessageId
      });
      recordAction({
        userId: auth.user.id,
        actor: auth.user.name,
        action: "message.send",
        subjectType: "member",
        subjectId: memberId,
        subjectLabel: member.name,
        detail: text.slice(0, 160)
      });
      return NextResponse.json({ message });
    } catch (error) {
      const message = updateMessageStatus(pending.id, {
        status: "failed",
        error: error instanceof Error ? error.message : "WhatsApp send failed."
      });
      return NextResponse.json({ message, error: message.error }, { status: 502 });
    }
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
}
