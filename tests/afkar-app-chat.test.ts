import test from "node:test";
import assert from "node:assert/strict";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

async function lib() {
  return await import("@/app/lib/afkar-app/chat");
}

function chatEvent(personId: number, data: Record<string, unknown>) {
  return {
    event_id: `e-${Math.random().toString(36).slice(2)}`,
    type: "message.created",
    occurred_at: new Date().toISOString(),
    data: { afkarwts_person_id: String(personId), message_id: `m-${Math.random().toString(36).slice(2)}`, ...data }
  };
}

test("رسالة من التطبيق بتنزل بالإنبوكس بمحادثتها، كداخلة غير مقروءة، وعليها «آب»", async () => {
  const { createMember, listMessages } = await import("@/app/lib/db");
  const { receiveAppMessage } = await lib();
  const member = createMember({ name: "ريم", phone: "+972500000401" });
  const result = await receiveAppMessage(chatEvent(member.id, { kind: "text", text: "مرحبا أفكار" }), async () => null);
  assert.equal(result.ok, true);
  const [m] = listMessages(member.id);
  assert.equal(m?.direction, "incoming");
  assert.equal(m?.channel, "app");
  assert.equal(m?.body, "مرحبا أفكار");
  assert.equal(m?.status, "received");
});

test("صورة وصوت: البايتات بتنسحب من التطبيق وبتنحفظ زي ميديا الواتساب", async () => {
  const { createMember, listMessages } = await import("@/app/lib/db");
  const { receiveAppMessage } = await lib();
  const member = createMember({ name: "سلمى", phone: "+972500000402" });
  const asked: string[] = [];
  const fetchBytes = async (id: string) => { asked.push(id); return { bytes: new Uint8Array([1, 2, 3]).buffer, type: "image/jpeg" }; };
  const ev = chatEvent(member.id, { kind: "image", text: "الغدا", mime: "image/jpeg" });
  assert.equal((await receiveAppMessage(ev, fetchBytes)).ok, true);
  await receiveAppMessage(chatEvent(member.id, { kind: "audio", text: "", mime: "audio/mp4" }), fetchBytes);
  const rows = listMessages(member.id);
  assert.equal(asked[0], ev.data.message_id);
  assert.equal(rows[0]?.messageType, "image");
  assert.equal(rows[0]?.body, "الغدا");
  assert.ok(rows[0]?.mediaUrl);
  assert.equal(rows[1]?.messageType, "audio");
  assert.equal(rows[1]?.channel, "app");
});

test("🔴 الميديا ما وصلت = فشل بيترجّع للتطبيق ليعيد، وما بينكتب ولا صف ناقص", async () => {
  const { createMember, listMessages } = await import("@/app/lib/db");
  const { receiveAppMessage } = await lib();
  const member = createMember({ name: "هبة", phone: "+972500000403" });
  const result = await receiveAppMessage(chatEvent(member.id, { kind: "image", mime: "image/jpeg" }), async () => null);
  assert.equal(result.ok, false);
  assert.equal(listMessages(member.id).length, 0);
});

test("الحدث المكرّر ما بيضاعف الرسالة", async () => {
  const { createMember, listMessages } = await import("@/app/lib/db");
  const { receiveAppMessage } = await lib();
  const member = createMember({ name: "دانا", phone: "+972500000404" });
  const ev = chatEvent(member.id, { kind: "text", text: "مرة" });
  await receiveAppMessage(ev, async () => null);
  const again = await receiveAppMessage({ ...ev, event_id: "different-delivery" }, async () => null);
  assert.equal(again.ok, true);
  assert.equal(listMessages(member.id).length, 1);
});

test("الرد بالتطبيق: آخر رسالة داخلة من التطبيق بتخلّي القناة الافتراضية «آب»", async () => {
  const { createMember, createMessage } = await import("@/app/lib/db");
  const { replyChannelFor } = await lib();
  const member = createMember({ name: "نور", phone: "+972500000405" });
  assert.equal(replyChannelFor(member.id), "whatsapp");
  createMessage({ memberId: member.id, direction: "incoming", body: "x", status: "received", channel: "app", appMessageId: "a1" });
  assert.equal(replyChannelFor(member.id), "app");
  createMessage({ memberId: member.id, direction: "incoming", body: "y", status: "received" });
  assert.equal(replyChannelFor(member.id), "whatsapp");
});

test("الرد للتطبيق: نص وصورة وصوت بس — فيديو وملف بيترفضوا بسبب واضح", async () => {
  const { appMediaKind } = await lib();
  assert.equal(appMediaKind("image/jpeg"), "image");
  assert.equal(appMediaKind("audio/mpeg"), "audio");
  assert.equal(appMediaKind("video/mp4"), null);
  assert.equal(appMediaKind("application/pdf"), null);
});

test("🔴 رسالة من التطبيق ما بتفتح نافذة الواتساب — والمحادثة عليها «آب» والرد الافتراضي بالتطبيق", async () => {
  const { createMember } = await import("@/app/lib/db");
  const { listThreads } = await import("@/app/lib/inbox");
  const { receiveAppMessage } = await lib();
  const member = createMember({ name: "لين", phone: "+972500000406" });
  await receiveAppMessage(chatEvent(member.id, { kind: "text", text: "سؤال" }), async () => null);
  const thread = listThreads({ limit: 500 }).threads.find((t) => t.memberId === member.id);
  assert.equal(thread?.hasApp, true);
  assert.equal(thread?.replyChannel, "app");
  assert.equal(thread?.windowOpen, false);
});
