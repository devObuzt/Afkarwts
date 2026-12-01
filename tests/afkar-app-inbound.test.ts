import test from "node:test";
import assert from "node:assert/strict";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

const SECRET = "inbound-secret-for-tests";

async function lib() {
  return await import("@/app/lib/afkar-app/inbound");
}

function event(over: Record<string, unknown> = {}) {
  return {
    event_id: `e-${Math.random().toString(36).slice(2)}`,
    type: "support.requested",
    occurred_at: new Date().toISOString(),
    data: {},
    ...over
  } as Parameters<Awaited<ReturnType<typeof lib>>["receiveAppEvent"]>[0];
}

test("التوقيع الصح بيمرق، وبسرّ تاني أو جسم متغيّر بينرفض", async () => {
  const { signInbound, verifyInbound } = await lib();
  const now = new Date("2026-12-01T10:00:00Z");
  const ts = String(Math.floor(now.getTime() / 1000));
  const body = JSON.stringify({ event_id: "x", type: "member.first_login" });

  assert.equal(verifyInbound(body, ts, signInbound(body, ts, SECRET), SECRET, now), true);
  assert.equal(verifyInbound(body, ts, signInbound(body, ts, "other"), SECRET, now), false);
  assert.equal(verifyInbound(`${body} `, ts, signInbound(body, ts, SECRET), SECRET, now), false);
  assert.equal(verifyInbound(body, ts, null, SECRET, now), false);
  assert.equal(verifyInbound(body, null, signInbound(body, ts, SECRET), SECRET, now), false);
});

test("🔑 طلب قديم موقّع صح بينرفض — الطابع برّا نافذة الـ٣٠٠ ثانية", async () => {
  const { signInbound, verifyInbound } = await lib();
  const signedAt = new Date("2026-12-01T10:00:00Z");
  const ts = String(Math.floor(signedAt.getTime() / 1000));
  const body = "{}";
  const signature = signInbound(body, ts, SECRET);

  assert.equal(verifyInbound(body, ts, signature, SECRET, new Date("2026-12-01T10:04:00Z")), true);
  assert.equal(verifyInbound(body, ts, signature, SECRET, new Date("2026-12-01T10:06:00Z")), false);
  // وكمان المستقبل: ساعة مقدّمة عند الطالب ما بتفتح الباب.
  assert.equal(verifyInbound(body, ts, signature, SECRET, new Date("2026-12-01T09:54:00Z")), false);
});

test("طلب مساعدة بيفتح مهمة على المنتسبة، ونصّها فيه الموضوع والرسالة", async () => {
  const { receiveAppEvent } = await lib();
  const { createMember } = await import("@/app/lib/db");
  const { listFollowups } = await import("@/app/lib/journeys/followups");

  const member = createMember({ name: "ريم", phone: "+972500000301" });
  const result = receiveAppEvent(
    event({
      type: "support.requested",
      data: { member_id: "app-1", afkarwts_person_id: String(member.id), topic: "الخطة", message: "ما لقيت بديل للفطور" }
    })
  );

  assert.equal(result.stored, true);
  assert.ok(result.taskId, "لازم تنفتح مهمة");
  const task = listFollowups({ kind: "manual", state: "open" }).find((row) => row.id === result.taskId);
  assert.ok(task, "المهمة لازم تبيّن بلائحة المهام المفتوحة");
  assert.equal(task.memberId, member.id);
  assert.match(task.reason, /طلبت مساعدة من التطبيق/);
  assert.match(task.reason, /الخطة/);
  assert.match(task.reason, /ما لقيت بديل للفطور/);
});

test("🔴 نفس الحدث مرتين: المهمة وحدة، والتانية بترجع «مكرّر» بنجاح", async () => {
  const { receiveAppEvent } = await lib();
  const { createMember } = await import("@/app/lib/db");
  const { listFollowups } = await import("@/app/lib/journeys/followups");

  const member = createMember({ name: "سماح", phone: "+972500000302" });
  const payload = event({ type: "review.requested", data: { afkarwts_person_id: member.id, note: "بدها مراجعة" } });

  const first = receiveAppEvent(payload);
  const again = receiveAppEvent(payload);

  assert.equal(first.duplicate, false);
  assert.equal(again.duplicate, true);
  assert.equal(again.taskId, null);
  // وهاد هو المهم: إعادة البعث ما بتضاعف مهمة على نفس المنتسبة.
  const mine = listFollowups({ kind: "manual" }).filter((row) => row.memberId === member.id);
  assert.equal(mine.length, 1);
});

test("حدث بلا منتسبة معروفة بينسجّل بلا مهمة — ومنعرف إنه ضاع", async () => {
  const { receiveAppEvent, listAppEvents } = await lib();

  const orphan = receiveAppEvent(event({ type: "support.requested", data: { afkarwts_person_id: "999999" } }));
  const noId = receiveAppEvent(event({ type: "member.first_login", data: { member_id: "app-77" } }));

  assert.equal(orphan.taskId, null);
  assert.equal(noId.taskId, null);
  const rows = listAppEvents(10);
  assert.equal(rows.find((row) => row.type === "support.requested" && row.memberId === null)?.outcome, "unknown_member");
  assert.equal(rows.find((row) => row.type === "member.first_login")?.outcome, "recorded");
});

test("نوع ما منعرفه بينسجّل وبيمرق — نوع جديد بالتطبيق ما بيسكّر طابوره", async () => {
  const { receiveAppEvent, listAppEvents } = await lib();

  const result = receiveAppEvent(event({ type: "attention.opened", data: { afkarwts_person_id: "1" } }));

  assert.equal(result.stored, true);
  assert.equal(result.taskId, null);
  assert.ok(listAppEvents(20).some((row) => row.type === "attention.opened"));
});

test("محو الحساب بيفتح مهمة — طقم الشغل لازم يعرف إنها مشت", async () => {
  const { receiveAppEvent } = await lib();
  const { createMember } = await import("@/app/lib/db");
  const { listFollowups } = await import("@/app/lib/journeys/followups");

  const member = createMember({ name: "هبة", phone: "+972500000303" });
  const result = receiveAppEvent(event({ type: "member.deleted", data: { afkarwts_person_id: member.id } }));

  const task = listFollowups({ kind: "manual" }).find((row) => row.id === result.taskId);
  assert.ok(task);
  assert.match(task.reason, /محت حسابها من التطبيق/);
});
