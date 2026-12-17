import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { useTempDataDir } from "./helpers/data-dir.ts";

useTempDataDir();

/**
 * «أضف منتسب» صار يحمل خطوات «تحويل لمنتسب» — الدفع والمنتَج.
 *
 * طلب وسام 17.12: «لما بدي أضيف منتسب، كل القواعد الموجودة حالياً،
 * بالإضافة للموجود بتحويل المنتسب من الواتساب».
 */

let seq = 0;

async function morningPayment(input: { phone?: string; name?: string; amount: number }) {
  const { getDb } = await import("@/app/lib/db");
  seq += 1;
  getDb()
    .prepare(
      `INSERT INTO payments (morning_id, paid_on, amount, client_name, client_phone, methods)
       VALUES (?, '2026-12-10', ?, ?, ?, '[3]')`
    )
    .run(`j-${seq}`, input.amount, input.name ?? "", input.phone ?? "");
  return Number((getDb().prepare("SELECT MAX(id) AS id FROM payments").get() as { id: number }).id);
}

test("🔑 شاشة الدفع بتشتغل على واحد لسّه ما انعمل — المطابقة على الرقم مش على معرّف", async () => {
  const { singleContext } = await import("@/app/lib/journeys/join-convert");
  await morningPayment({ phone: "+972521117001", amount: 480 });

  const context = singleContext({ name: "سلام حاج", phone: "0521117001" }, true);

  assert.equal(context.memberId, null, "لسّه ما إله صف");
  assert.equal(context.payments.length, 1, "ولقينا دفعته رغم إنه مش بالقاعدة");
  assert.equal(context.payments[0].matchedBy, "phone");
  assert.ok(context.products.length > 0, "لائحة المنتجات بتوصل مع المعاينة");
});

test("🔒 بلا صلاحية الدخل ما بتوصل ولا دفعة — بس الشاشة بتضل تشتغل", async () => {
  const { singleContext } = await import("@/app/lib/journeys/join-convert");
  await morningPayment({ phone: "+972521117002", amount: 300 });

  const context = singleContext({ name: "ريم", phone: "0521117002" }, false);
  assert.deepEqual(context.payments, []);
  assert.equal(context.maySeeIncome, false);
  assert.ok(context.products.length > 0);
});

test("الاسم العبري المحفوظ بيغلب الاقتراح", async () => {
  const { createMember, getDb } = await import("@/app/lib/db");
  const { singleContext } = await import("@/app/lib/journeys/join-convert");
  const { hebrewNameFor } = await import("@/app/lib/forms/hebrew-name");

  const person = createMember({ name: "خديجة", phone: "+972521117003" })!;
  assert.equal(
    singleContext({ name: "خديجة", phone: "0521117003" }, true).hebrewName,
    hebrewNameFor("خديجة"),
    "بلا محفوظ بنقترح"
  );

  getDb().prepare("UPDATE members SET hebrew_name = ? WHERE id = ?").run("חדיג׳ה", person.id);
  assert.equal(
    singleContext({ name: "خديجة", phone: "0521117003" }, true).hebrewName,
    "חדיג׳ה",
    "المحفوظ ما بينتخمّن فوقه"
  );
});

test("المنتَج بيحوّله لمنتسب بنفس الضمّ", async () => {
  const { createMember, getMember } = await import("@/app/lib/db");
  const { convertJoined } = await import("@/app/lib/journeys/join-convert");

  const person = createMember({ name: "لؤى", phone: "+972521117004" })!;
  assert.equal(person.stage, "club");

  const result = convertJoined(
    { phone: "0521117004", convert: { paid: true, method: 3, products: ["clean"] }, mayLinkPayment: true },
    1
  );

  assert.ok(result?.ok, "التحويل نجح");
  assert.equal(getMember(person.id)!.stage, "member");
  assert.deepEqual(result.labels, ["clean"]);
});

test("🔑 بلا منتَج = بلا تحويل — المسار السريع «ضمّه وبس» ما انكسر", async () => {
  const { createMember, getMember } = await import("@/app/lib/db");
  const { convertJoined } = await import("@/app/lib/journeys/join-convert");

  const person = createMember({ name: "نور", phone: "+972521117005" })!;
  assert.equal(convertJoined({ phone: "0521117005", convert: undefined, mayLinkPayment: true }, 1), null);
  assert.equal(convertJoined({ phone: "0521117005", convert: { products: [] }, mayLinkPayment: true }, 1), null);
  assert.equal(getMember(person.id)!.stage, "club", "ضل عضو نادي");
});

/**
 * 🔴 **التحويل ما بيكتب فوق قرار الضمّ.**
 *
 * شاشة المراجعة بتسأل «خلّي القديم / الجديد محلّه / الاثنين» —
 * ولو التحويل بعت الاسم المكتوب بالشاشة، كان «خلّي القديم» بينلغي
 * بصمت بالخطوة اللي بعدها.
 */
test("🔴 «خلّي القديم» بيضل محفوظ بعد التحويل", async () => {
  const { createMember, getMember } = await import("@/app/lib/db");
  const { convertJoined } = await import("@/app/lib/journeys/join-convert");

  const person = createMember({ name: "الاسم القديم", phone: "+972521117006" })!;
  const result = convertJoined(
    { phone: "0521117006", convert: { products: ["step"] }, mayLinkPayment: true },
    1
  );

  assert.ok(result?.ok);
  assert.equal(getMember(person.id)!.name, "الاسم القديم");
});

test("🔒 بلا صلاحية الدخل ما بتنربط دفعة حتى لو انبعت معرّفها", async () => {
  const { createMember, getDb } = await import("@/app/lib/db");
  const { convertJoined } = await import("@/app/lib/journeys/join-convert");

  const person = createMember({ name: "سناء", phone: "+972521117007" })!;
  const paymentId = await morningPayment({ phone: "+972521117007", amount: 700 });

  const result = convertJoined(
    { phone: "0521117007", convert: { paid: true, method: 3, paymentId, products: ["clean"] }, mayLinkPayment: false },
    1
  );

  assert.ok(result?.ok);
  assert.equal(result.linkedPayment, false);
  const row = getDb().prepare("SELECT member_id FROM payments WHERE id = ?").get(paymentId) as {
    member_id: number | null;
  };
  assert.equal(row.member_id, null);
  assert.ok(person.id > 0);
});

test("منتَج برّا اللائحة بينرفض — الملصقات ما بتنخترع من الطلب", async () => {
  const { createMember } = await import("@/app/lib/db");
  const { convertJoined } = await import("@/app/lib/journeys/join-convert");

  createMember({ name: "مها", phone: "+972521117008" });
  const result = convertJoined(
    { phone: "0521117008", convert: { products: ["ملصق-مخترع"] }, mayLinkPayment: true },
    1
  );
  assert.equal(result?.ok, false);
});

test("الضمّ نجح والتحويل ما لقى الرقم — بيرجّع خطأ مش بينهار", async () => {
  const { convertJoined } = await import("@/app/lib/journeys/join-convert");
  const result = convertJoined(
    { phone: "0529999999", convert: { products: ["clean"] }, mayLinkPayment: true },
    1
  );
  assert.equal(result?.ok, false);
});

/**
 * 🔴 **النافذة لازم تضل بورتال على `body`.**
 *
 * `.waPane` عليها `position: sticky`، و`sticky` بتعمل سياق تكديس لحالها
 * مهما كان `z-index` — فنافذة جوّاتها بتنحبس جوّا سياق اللوحة، وصفوف
 * صفحة المسار (`a.crmRow { position: relative }`) بتنرسم فوقها. انكشف
 * على `/new/paths/7` بتسجيل وسام 17.12: الأسماء بتمرق فوق البوب-أب.
 * رفع `z-index` ما بيحلّها — القيد سياق مش رقم.
 */
const OVERLAYS = ["app/new/whatsapp/ConvertToMember.tsx", "app/new/whatsapp/NewContact.tsx"];

test("🔴 نوافذ لوحة الواتساب كلها بورتال على document.body", () => {
  for (const file of OVERLAYS) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.ok(/createPortal\(/.test(source), `${file} بدّه بورتال`);
    assert.ok(/document\.body/.test(source), `${file} بدّه ينزل على body`);
  }
});

test("🔴 و`.waPane` لسّه `sticky` — وهي السبب اللي البورتال موجود عشانه", () => {
  const css = readFileSync(new URL("../app/new/crm.css", import.meta.url), "utf8");
  const pane = css.slice(css.indexOf(".crm .waPane {"));
  assert.ok(/position: sticky/.test(pane.slice(0, pane.indexOf("}"))), "لو راحت الـsticky، راح سبب البورتال");
});
