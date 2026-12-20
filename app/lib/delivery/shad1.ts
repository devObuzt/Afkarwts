import type { Parcel } from "./parcels";

/**
 * شدوان — Store API.
 *
 * دليلهم: https://shad1.co.il/developers/store-api/
 *
 * 🔑 **الـAPI بيتعرّف على التكرار لحاله.** نفس `order_id` بترجّع نفس
 * الطلبية بـ200 و`duplicate: true` بدل ما تعمل شحنة تانية — انفحص
 * فعلياً 07.12.2026: نفس الـ`package_id` بالمرتين. فإعادة المحاولة
 * بعد انقطاع آمنة **بشرط نفس المعرّف**.
 *
 * 🔒 **المفتاح من البيئة وبس.** دليلهم بيقول نصّاً إنه ما بينحطّ بريبو
 * ولا بجافاسكربت متصفّح. والمفتاح التجريبي بيبلّش `shad1_test_` والحقيقي
 * `shad1_live_` — فالبيئة بتنقرا من المفتاح نفسه ومن `/ping`، مش
 * بإعداد منفصل حدا بينسى يغيّره.
 */

const TEST_BASE = "https://us-central1-shad1delivery-test.cloudfunctions.net/api/v1";
const LIVE_BASE = "https://us-central1-shad1-prod.cloudfunctions.net/api/v1";

/**
 * 🔴 **البيئة بتتبع المفتاح، مش إعداد تاني.**
 *
 * شدوان بيئتين بعنوانين مختلفين، وكل مفتاح بيشتغل على بيئته وبس:
 * مفتاح حقيقي على عنوان التجربة بيرجّع **401 `unauthorized`** (انقاس
 * فعلياً 20.12.2026). يعني لو العنوان انحفظ بمتغيّر لحاله، كان كل
 * نسيان بتبديله بيوقّف **كل** شحنات شدوان برسالة بتقرا «المفتاح
 * غلط» — والمفتاح سليم والعنوان هو الغلط.
 *
 * فالعنوان بينشتقّ من بادئة المفتاح. `SHAD1_BASE_URL` ضلّت تجاوزاً
 * صريحاً لو احتاجوا عنوان تالت، بس ما بقي إشي يلزم ضبطه بالعادة.
 */
function baseFor(key: string) {
  return key.startsWith("shad1_live_") ? LIVE_BASE : TEST_BASE;
}

function config() {
  const key = process.env.SHAD1_API_KEY ?? "";
  const base = (process.env.SHAD1_BASE_URL || baseFor(key)).replace(/\/+$/, "");
  return { key, base };
}

/** العنوان اللي رح ينضرب فعلياً — للفحص وللشاشة، بلا ما ينكشف المفتاح. */
export function shad1Base() {
  return config().base;
}

export function shad1Configured() {
  return config().key !== "";
}

/** «تجريبي» أو «حقيقي» من شكل المفتاح — بلا ما ينكشف المفتاح. */
export function shad1KeyEnv() {
  const { key } = config();
  if (key.startsWith("shad1_live_")) {
    return "live";
  }
  if (key.startsWith("shad1_test_")) {
    return "test";
  }
  return key ? "unknown" : "missing";
}

type Json = Record<string, unknown>;

async function call(path: string, init: RequestInit = {}) {
  const { key, base } = config();
  if (!key) {
    throw new Error("مفتاح شدوان مش مركّب (SHAD1_API_KEY).");
  }

  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {})
    },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000)
  });

  const text = await response.text();
  let body: Json = {};
  try {
    body = text ? (JSON.parse(text) as Json) : {};
  } catch {
    body = { raw: text.slice(0, 400) };
  }
  return { status: response.status, body };
}

/** فحص الربط: بيرجّع اسم المتجر والبيئة من عندهم. */
export async function shad1Ping() {
  const { status, body } = await call("/ping");
  if (status !== 200) {
    return { ok: false as const, error: errorText(body, status) };
  }
  return {
    ok: true as const,
    storeName: String(body.store_name ?? ""),
    env: String(body.env ?? "")
  };
}

/**
 * نتيجة محاولة إرسال وحدة.
 *
 * 🔑 **`created` هو السؤال الحاسم عند الفشل: هل الشحنة ممكن تكون
 * انعملت؟** مش «هل نعيد المحاولة؟» — لأن إعادة المحاولة بتكون آمنة
 * لسبب تاني تماماً (إنّ الشركة بتتعرّف على التكرار). خلط السؤالين
 * هو اللي فتح باب الصندوقين بأول نسخة.
 *
 * - `"no"` — أكيد ما انعملت، أو الشركة بتتعرّف على التكرار فإعادة
 *   الإرسال بنفس المعرّف ما بتعمل شحنة تانية. بينفتح للإعادة.
 * - `"maybe"` — ممكن تكون انعملت والرد ضاع. بيضل مقفول لحد ما يفحصها
 *   إنسان عندهم.
 */
export type CarrierSend =
  | { ok: true; remoteId: string; tracking: string; duplicate: boolean; payload: Json }
  | { ok: false; error: string; payload: Json; created: "no" | "maybe" };

export async function shad1Send(parcel: Parcel): Promise<CarrierSend> {
  const payload: Json = {
    order_id: parcel.orderId,
    customer: { name: parcel.name, phone: parcel.phone },
    address: parcel.address,
    // الصناديق مدفوعة سلفاً — السائق ما بيقبض ولا شيكل. وإذا انبعت
    // مبلغ بالغلط، السائق بيطلبه من المرأة.
    cod_amount: 0,
    items_count: 1,
    ...(parcel.notes ? { notes: parcel.notes } : {})
  };

  const { status, body } = await call("/orders", { method: "POST", body: JSON.stringify(payload) });

  if (status === 201 || status === 200) {
    return {
      ok: true,
      remoteId: String(body.package_id ?? ""),
      tracking: String(body.package_id ?? ""),
      duplicate: body.duplicate === true,
      payload
    };
  }

  return {
    ok: false,
    error: errorText(body, status),
    payload,
    // 🔑 عند شدوان الإعادة آمنة **دايماً** بنفس `order_id`: إذا كانت
    // الطلبية انعملت فعلاً والرد ضاع، الإعادة بترجّع نفس
    // `package_id` مع `duplicate: true` بدل ما تعمل شحنة تانية
    // (انفحص على بيئتهم 07.12.2026). فحتى المهلة ما بتخلّي الحالة
    // «ما منعرف» — السجل بينصلّح لحاله بالإعادة.
    created: "no"
  };
}

function errorText(body: Json, status: number) {
  const error = body.error as { code?: string; message?: string; field?: string } | undefined;
  if (error?.message) {
    return [error.message, error.field ? `(${error.field})` : "", `[${error.code ?? status}]`]
      .filter(Boolean)
      .join(" ");
  }
  return `شدوان ردّت ${status}`;
}
