import { normalizeTown } from "@/app/lib/forms/regions";
import type { Parcel } from "./parcels";
import type { CarrierSend } from "./shad1";

/**
 * رود فينيتي — Business API.
 *
 * دليلهم: https://new.roadfn.com/Developer/Help
 *
 * 🔴 **ولا حماية من التكرار عندهم.** `CreateShipmentConfirm` بتعمل شحنة
 * جديدة كل استدعاء — ما في `order_id` ولا رد «مكرّرة» زي شدوان. لهيك
 * الحارس الوحيد هو سجلّنا (`delivery_sends`) والفحص **قبل** الطلب.
 * وبنبعت `ShipmentTrackingNo` من عندنا عشان الشحنة تكون على الأقل
 * **ملقيّة** بالبحث لو صار شك.
 *
 * 🔑 **التوكن JWT وعمره يوم.** بينجاب من `/api/Login` وبينخزّن
 * بالذاكرة لحد ما يقرب ينتهي — تسجيل دخول لكل شحنة بيعني 22 تسجيل
 * للدفعة الوحدة.
 *
 * ⚠️ **`clientAreaID` إجباري ورقمه من عندهم.** إحنا عندنا أسماء بلاد
 * بالعربي والعبري، وهنّي بدهم معرّف منطقة من `/Areas`. فالمطابقة
 * بتصير مرة وبتنخزّن، وبلاها الشحنة بتنرفض أو بتنزل بمنطقة غلط.
 *
 * 🚧 **مش متحقَّق منه بعد** — ما وصلنا اسم مستخدم وكلمة سر لحساب
 * التاجر، فولا استدعاء واحد انفحص على بيئتهم. الكود مبني على دليلهم
 * حرفياً وبيضل مسوّدة لحد أول `/api/Login` ناجح.
 */

function config() {
  return {
    base: (process.env.ROADFN_BASE_URL ?? "https://new.roadfn.com").replace(/\/+$/, ""),
    username: process.env.ROADFN_USERNAME ?? "",
    password: process.env.ROADFN_PASSWORD ?? "",
    device: process.env.ROADFN_DEVICE_TOKEN ?? "afkar-heartbeat"
  };
}

export function roadfnConfigured() {
  const { username, password } = config();
  return username !== "" && password !== "";
}

type Json = Record<string, unknown>;

/** التوكن بالذاكرة. بينتجدّد قبل ما يخلص بخمس دقايق. */
let session: { token: string; until: number } | null = null;

async function token() {
  if (session && session.until > Date.now() + 5 * 60_000) {
    return session.token;
  }

  const { base, username, password, device } = config();
  if (!username || !password) {
    throw new Error("اعتمادات رود فينيتي مش مركّبة (ROADFN_USERNAME / ROADFN_PASSWORD).");
  }

  const response = await fetch(`${base}/api/Login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ UserName: username, Password: password, DeviceToken: device }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000)
  });

  const body = (await response.json().catch(() => ({}))) as Json;
  if (!response.ok || !body.Token) {
    // 🔒 ولا كلمة سر ولا توكن بينكتبوا بالخطأ — دليلهم بيقول هاد نصّاً.
    throw new Error(`تسجيل الدخول لرود فينيتي فشل (${response.status}).`);
  }

  // دليلهم: الدور لازم يكون business أو Marketer حتى يفتح Business API.
  const role = String(body.Role ?? "");
  if (role !== "business" && role !== "Marketer") {
    throw new Error(`حساب رود فينيتي دوره «${role}» — ما بيفتح Business API.`);
  }

  const expires = Date.parse(String(body.expires ?? ""));
  session = {
    token: String(body.Token),
    until: Number.isFinite(expires) ? expires : Date.now() + 12 * 3600_000
  };
  return session.token;
}

async function call(path: string, init: RequestInit = {}) {
  const { base } = config();
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${await token()}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {})
    },
    cache: "no-store",
    signal: AbortSignal.timeout(25_000)
  });

  const text = await response.text();
  let body: unknown = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text.slice(0, 400) };
  }
  return { status: response.status, body };
}

/** فحص الربط: تسجيل دخول + قراءة بروفايل التاجر. */
export async function roadfnPing() {
  try {
    const { status, body } = await call("/api/Business/Profile");
    if (status !== 200) {
      return { ok: false as const, error: `رود فينيتي ردّت ${status} على البروفايل.` };
    }
    const profile = body as Json;
    return {
      ok: true as const,
      storeName: String(profile.FullName ?? profile.fullName ?? profile.UserName ?? "")
    };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "فشل غير معروف." };
  }
}

/**
 * جدول البلد ← معرّف المنطقة عندهم.
 *
 * بينجاب مرة لكل تشغيل. المطابقة بـ`normalizeTown` — نفس التسوية
 * اللي بتطابق أسماء البلاد بكل الملف، فـ«ג'לג'וליה» و«جلجولية»
 * بيوصلوا لنفس المفتاح.
 */
let areas: Map<string, number> | null = null;

export async function roadfnAreas(refresh = false) {
  if (areas && !refresh) {
    return areas;
  }
  const { status, body } = await call("/api/Business/Areas");
  if (status !== 200 || !Array.isArray(body)) {
    throw new Error(`جلب مناطق رود فينيتي فشل (${status}).`);
  }

  const next = new Map<string, number>();
  for (const row of body as Json[]) {
    const id = Number(row.Id ?? row.id ?? row.AreaId ?? row.areaId);
    const names = [row.Name, row.name, row.AreaName, row.areaName, row.NameAr, row.NameHe];
    if (!Number.isFinite(id)) {
      continue;
    }
    for (const name of names) {
      if (typeof name === "string" && name.trim()) {
        const key = normalizeTown(name);
        // أول اسم بيفوز: قائمتهم فيها تكرار، والمطابقة الأولى أقرب.
        if (!next.has(key)) {
          next.set(key, id);
        }
      }
    }
  }
  areas = next;
  return areas;
}

export async function roadfnSend(parcel: Parcel): Promise<CarrierSend> {
  let areaId: number | undefined;
  try {
    const table = await roadfnAreas();
    areaId = table.get(normalizeTown(parcel.town));
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "فشل جلب المناطق.",
      payload: {},
      // ولا طلب إنشاء انفتح — الفشل كان على جلب المناطق قبله.
      created: "no"
    };
  }

  if (areaId === undefined) {
    // ⚠️ بلد ما إلها معرّف عندهم: الشحنة بتنوقف هون بدل ما تنبعت
    // بمنطقة مخمّنة. السائق اللي بياخد منطقة غلط بيرجع الصندوق.
    return {
      ok: false,
      error: `«${parcel.town}» ما إلها منطقة عند رود فينيتي — بدها مطابقة يدوية.`,
      payload: { town: parcel.town },
      // انوقفت عندنا قبل أي اتصال.
      created: "no"
    };
  }

  const payload: Json = {
    // المعرّف من عندنا: بلا حماية تكرار عندهم، هاد اللي بيخلّي الشحنة
    // ملقيّة بـ`GetShipmentsDetails?Barcode=` لو صار شك.
    ShipmentTrackingNo: parcel.orderId,
    clientName: parcel.name,
    clientPhone: parcel.phone,
    clientAddress: parcel.address,
    clientAreaID: String(areaId),
    // الصناديق مدفوعة سلفاً: ولا تحصيل على السائق.
    shipmentTotal: 0,
    retPay: false,
    shipmentContains: "صندوق أفكار",
    ...(parcel.notes ? { remarks: parcel.notes } : {})
  };

  try {
    const { status, body } = await call("/api/Business/CreateShipmentConfirm", {
      method: "POST",
      body: JSON.stringify(payload)
    });

    if (status < 200 || status >= 300) {
      // 🔴 4xx = رفضوها، فأكيد ما انعملت. 5xx = ممكن تكون انعملت
      // وفشل الرد — وما إلهم حماية تكرار، فالإعادة بتعمل شحنة تانية.
      return {
        ok: false,
        error: `رود فينيتي ردّت ${status}.`,
        payload,
        created: status >= 500 ? "maybe" : "no"
      };
    }

    const result = (body ?? {}) as Json;
    const data = (result.data ?? result) as Json;
    return {
      ok: true,
      remoteId: String(data.ShipmentId ?? data.shipmentId ?? data.Id ?? ""),
      tracking: String(data.ShipmentTrackingNo ?? data.trackingNumber ?? parcel.orderId),
      duplicate: false,
      payload
    };
  } catch (error) {
    // 🔴 المهلة هون **مش** إذن لإعادة محاولة: الشحنة ممكن تكون انعملت
    // والرد ضاع، وما إلهم حماية تكرار — فإعادة عمياء = صندوقين
    // وفاتورة مضاعفة. بتنكتب «ما منعرف» وبتضل مقفولة لحد ما حدا يفحص
    // بـ`GetShipmentsDetails?Barcode=` تبع `ShipmentTrackingNo` اللي
    // بعتناه.
    return {
      ok: false,
      error: error instanceof Error ? error.message : "انقطاع بالاتصال.",
      payload,
      created: "maybe"
    };
  }
}
