import { normalizeTown, type Region } from "@/app/lib/forms/regions";
import { latinDigits, type Parcel } from "./parcels";
import type { CarrierSend } from "./shad1";

/**
 * رود فينيتي — Business API.
 *
 * دليلهم: https://new.roadfn.com/Developer/Help
 *
 * ✅ **متحقَّق منه على حسابهم الحي** (حساب «كلين» `004266`، 09.12.2026):
 * تسجيل دخول · بروفايل · مدن · مناطق · حالات · إنشاء مسودة · قراءة
 * بالباركود · تبديل حالة. اللي تحت مكتوب على **اللي ردّوه فعلاً**، مش
 * على الدليل — والدليل كذب بأربع نقط، كل وحدة منهن موثّقة بمحلها.
 *
 * 🔴 **1. الرد ما بيقول نجاح ولا فشل.** `UpdateShipmentStatus` ردّت
 * **200** وجوّاتها نص استثناء .NET (`Object reference not set…`)
 * **والحالة ما تغيّرت**. يعني فحص `status < 300` بيقرا الفشل نجاح.
 * القاعدة: 200 + جسم **نص** = فشل. 200 + JSON أو فاضي = نجاح. وبعد كل
 * إنشاء **بنقرا من عندهم** بالباركود — الرد ما بيثبت ولا إشي.
 *
 * 🔴 **2. `clientCityID` ما بينفحص مقابل `clientAreaID`.** بعتنا مدينة
 * القدس مع منطقة جنين — **انقبلت ونزلت بجنين**. يعني معرّف منطقة غلط
 * بيبعت الصندوق لمدينة تانية بلا ولا تحذير. لهيك المطابقة محصورة
 * بمدن المنطقة (`REGION_CITIES`) ومستحيل تطلع برّاها.
 *
 * 🔴 **3. التلفون عشر خانات بالضبط.** `+970594183188` بترجع 400، بينما
 * `0594183188` بتمرق — والضفة هي بالضبط منطقة رود فينيتي، يعني بلا
 * هالتسوية **كل** طرد ضفة بينرفض.
 *
 * 🔴 **4. `Role` بترجع رقم `3` مش نص `"business"`** زي ما الدليل بيقول،
 * وعمر التوكن **يومين** مش يوم.
 *
 * 🔴 **ولا حماية من التكرار عندهم.** `CreateShipmentConfirm` بتعمل شحنة
 * جديدة كل استدعاء — ما في `order_id` ولا رد «مكرّرة» زي شدوان. لهيك
 * الحارس الوحيد هو سجلّنا (`delivery_sends`) والفحص **قبل** الطلب،
 * و`ShipmentTrackingNo` من عندنا عشان الشحنة تكون **ملقيّة** بـ
 * `GetShipmentsDetails?Barcode=` لو صار شك.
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

/**
 * التلفون بشكلهم: **عشر خانات بالضبط**، ولا إشي غير أرقام.
 *
 * مقاس على بيئتهم: 13 خانة (`+970…`) بترجع
 * `must be a string with a minimum length of 10 and a maximum length
 * of 10`. ورقم الضفة بينزل لعشرة بشيل مفتاح الدولة وحط صفر محله —
 * `+970594183188` ← `0594183188`.
 */
export function roadfnPhone(value: string) {
  let digits = latinDigits(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("970") || digits.startsWith("972")) {
    digits = digits.slice(3);
  }
  digits = digits.replace(/^0+/, "");
  const local = `0${digits}`;
  return local.length === 10 ? local : "";
}

/** التوكن بالذاكرة. بينتجدّد قبل ما يخلص بخمس دقايق. */
let session: { token: string; until: number } | null = null;

export function roadfnResetSession() {
  session = null;
  areas = null;
}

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

  // ⚠️ الدليل بيقول الدور بيرجع `"business"`، وبيئتهم بترجّع **`3`**.
  // الفحص على الاتنين عشان ما ينكسر لو صلّحوه.
  const role = String(body.Role ?? "");
  if (!["3", "business", "Marketer"].includes(role)) {
    throw new Error(`حساب رود فينيتي دوره «${role}» — ما بيفتح Business API.`);
  }

  const expires = Date.parse(String(body.expires ?? ""));
  session = {
    token: String(body.Token),
    until: Number.isFinite(expires) ? expires : Date.now() + 12 * 3600_000
  };
  return session.token;
}

type Reply = { status: number; body: unknown; fault: string | null };

/**
 * 🔑 **قراءة الرد عندهم.**
 *
 * بيردّوا 200 على الفشل، والعلامة الوحيدة إنّ الجسم **نص** مش JSON:
 * إمّا استثناء .NET أو رسالة شغل («Error to convert status…»). والنجاح
 * إمّا JSON أو جسم فاضي أو `""`.
 */
function readFault(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed === '""') {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return trimmed.slice(0, 200);
  }
  // JSON بس قيمته نص = رسالة خطأ متغلّفة بعلامات تنصيص.
  if (typeof parsed === "string") {
    return parsed.trim() ? parsed.trim().slice(0, 200) : null;
  }
  return null;
}

async function call(path: string, init: RequestInit = {}): Promise<Reply> {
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
  const fault = response.ok ? readFault(text) : null;
  let body: unknown = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text.slice(0, 400) };
  }
  return { status: response.status, body, fault };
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
      storeName: String(profile.FullName ?? profile.UserNAme ?? profile.UserName ?? "")
    };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "فشل غير معروف." };
  }
}

/**
 * منطقتنا ← مدن رود فينيتي المسموحة.
 *
 * 🔴 **الحصر إجباري مش تحسين.** أسماء البلاد بتتكرّر عندهم بين المدن:
 * «الطيبة» موجودة بجنين وبرام الله، و«كفار سابا» بمناطق الداخل
 * وبقلقيلية، و«الرامة» بالداخل وبجنين. ومن قياس 09.12 طلع إنّ
 * `clientCityID` ما بينفحص — فمطابقة مفتوحة بتبعت طيبة المثلث على
 * **جنين** بلا ولا رسالة خطأ.
 */
const REGION_CITIES: Record<Region, number[]> = {
  north: [1014],
  center: [1014],
  south: [1014, 1020],
  jerusalem: [1011, 1015, 1016],
  westbank: [1, 1004, 1005, 1006, 1007, 1008, 1009, 1010, 1012, 1013]
};

/**
 * بلادنا اللي اسمها عندهم مكتوب غير.
 *
 * 🔑 **القيمة نص مش معرّف.** حطّ المعرّف الرقمي بيثبّت جدولهم بكودنا —
 * وهنّي بيزيدوا مناطق ويرقّموها من جديد. فالقيمة هون **جزء من اسم
 * المنطقة عندهم**، وبينبحث جوّا مدن المنطقة وبس.
 *
 * - «الطيبة» و«الطيرة» عندهم **طيبة/طيرة المثلث** — والاسم الحافي
 *   بيطابق طيبة جنين وطيرة رام الله، يعني طرد المثلث بيروح للضفة.
 * - «نابلس» و«رام الله» ما إلهن منطقة باسم المدينة: كل مناطقهن أحياء
 *   وشوارع، فالافتراضي وسط البلد.
 */
const TOWN_HINTS: Record<string, string> = {
  "الطيبة": "طيبة المثلث",
  "الطيرة": "طيرة المثلث",
  "جلجولية": "جلجوليا",
  "رمات غان": "رمات جان",
  "عين رافا": "عين رافه",
  "نابلس": "نابلس-وسط البلد",
  "رام الله": "رام الله البلد",
  // ⚠️ **تل أبيب عندهم خمس أحياء وبلا منطقة عامة** (نڤي شأنان · رمات
  // أڤيڤ · يافا · شخونات تكڤا · دزينجوف). اسم بلدنا نفسه «تل أبيب -
  // يافا»، فبتنزل على منطقة يافا. 🔑 **ومنتسبة ساكنة شمال تل أبيب
  // بدها تصليح بالإيد** — المنطقة بتحدّد المسار والتسعيرة، والعنوان
  // لحاله ما بيصلّحها.
  "تل أبيب - يافا": "يافا تل ابيب"
};

type Area = { id: number; cityId: number; town: string; name: string };

let areas: Area[] | null = null;

/**
 * اسم البلد من `AreaName` تبعهم.
 *
 * شكلهم: `«<مدينة>-<بلد><زبالة>»` — و«الزبالة» حقيقية: `/999✅`،
 * `/ التوصيل 3 ايام`، `/الرجاء كتابة عنوان واضح`، تاب بنص الاسم،
 * وأرقام مرمية. مقاس على 1,338 منطقة: البرش بيطلّع 1,251 اسم نظيف.
 */
export function roadfnAreaTown(areaName: string, cityName: string) {
  let text = (areaName ?? "").replace(/\t/g, " ");
  const cut = text.split("-");
  if (cut.length > 1 && normalizeTown(cut[0]).startsWith(normalizeTown(cityName).slice(0, 4))) {
    text = cut.slice(1).join("-");
  }
  text = text.split(/[/\\]/)[0];
  text = text.replace(/[0-9٠-٩۰-۹]+/g, " ");
  text = text.replace(/(التوصيل|يوم الخميس|الرجاء[^\n]*|المدينه|المدينة)/g, " ");
  return normalizeTown(text);
}

export async function roadfnAreas(refresh = false) {
  if (areas && !refresh) {
    return areas;
  }

  const cities = await call("/api/Business/Cities");
  if (cities.status !== 200 || !Array.isArray(cities.body)) {
    throw new Error(`جلب مدن رود فينيتي فشل (${cities.status}).`);
  }
  const cityName = new Map<number, string>();
  for (const row of cities.body as Json[]) {
    cityName.set(Number(row.Id), String(row.ArabicCityName ?? row.CityName ?? "").trim());
  }

  const reply = await call("/api/Business/Areas");
  if (reply.status !== 200 || !Array.isArray(reply.body)) {
    throw new Error(`جلب مناطق رود فينيتي فشل (${reply.status}).`);
  }

  const next: Area[] = [];
  for (const row of reply.body as Json[]) {
    const id = Number(row.Id);
    const cityId = Number(row.CityId);
    const name = String(row.AreaName ?? "").trim();
    if (!Number.isFinite(id) || !Number.isFinite(cityId) || !name) {
      continue;
    }
    next.push({ id, cityId, name, town: roadfnAreaTown(name, cityName.get(cityId) ?? "") });
  }
  areas = next;
  return areas;
}

/** معرّف المنطقة لبلد عنا، محصور بمدن منطقتها. */
export function roadfnMatch(table: Area[], town: string, region: Region) {
  const allowed = REGION_CITIES[region];
  const scope = table.filter((area) => allowed.includes(area.cityId));
  const key = normalizeTown(town);

  const exact = scope.find((area) => area.town === key);
  if (exact) {
    return exact;
  }

  const hint = TOWN_HINTS[town.trim()];
  if (hint) {
    const wanted = normalizeTown(hint);
    const found = scope.filter((area) => normalizeTown(area.name).includes(wanted));
    // 🔴 **الغموض بيوقف، ما بيخمّن.** أول تجربة للتلميحات بعتت نابلس
    // على **قلقيلية**: «وسط البلد» اسم حي موجود بتسع مدن، وأول مطابقة
    // فازت. ومعرّف منطقة غلط ما بيرجّع خطأ عندهم — بيوصّل لمدينة
    // تانية بصمت. فلما التلميح يطابق أكتر من وحدة، الطلبية بتنوقف
    // وبتتعرض بالشاشة بدل ما تنبعت على تخمين.
    if (found.length === 1) {
      return found[0];
    }
  }
  return null;
}

export async function roadfnSend(parcel: Parcel): Promise<CarrierSend> {
  if (parcel.region === null) {
    return { ok: false, error: `«${parcel.town}» بلا منطقة عنا.`, payload: {}, created: "no" };
  }

  const phone = roadfnPhone(parcel.phone);
  if (!phone) {
    // بينوقف قبل الاتصال: شكلهم عشر خانات بالضبط وبيرجّعوا 400.
    return {
      ok: false,
      error: `تلفون «${parcel.phone}» ما بينزل لعشر خانات — رود فينيتي بترفضه.`,
      payload: { phone: parcel.phone },
      created: "no"
    };
  }

  let area: Area | null = null;
  try {
    // 🔴 **بالعربي، مش باللي بتعرضه الشاشة.** جدول مناطقهم عربي،
    // و`parcel.town` عبري لما تكون النقحرة متثبّتة — والمطابقة
    // العبرية بترجّع «ما إلها منطقة» على كل شحنة عندهم.
    area = roadfnMatch(await roadfnAreas(), parcel.townArabic || parcel.town, parcel.region);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "فشل جلب المناطق.",
      payload: {},
      // ولا طلب إنشاء انفتح — الفشل كان على جلب المناطق قبله.
      created: "no"
    };
  }

  if (!area) {
    // ⚠️ بلد ما إلها منطقة بمدن منطقتها: بتنوقف هون بدل ما تنبعت
    // بمنطقة مخمّنة. ومعرّف غلط عندهم بيروح لمدينة تانية بلا خطأ.
    const matched = parcel.townArabic || parcel.town;
    return {
      ok: false,
      error: `«${matched}» ما إلها منطقة عند رود فينيتي — بدها مطابقة يدوية.`,
      payload: { town: matched },
      created: "no"
    };
  }

  const payload: Json = {
    // المعرّف من عندنا: بلا حماية تكرار عندهم، هاد اللي بيخلّي الشحنة
    // ملقيّة بـ`GetShipmentsDetails?Barcode=` لو صار شك.
    shipmentTrackingNo: parcel.orderId,
    shipmentTypeID: 1,
    clientName: parcel.name,
    clientPhone: phone,
    clientAddress: parcel.address,
    clientCityID: String(area.cityId),
    clientAreaID: String(area.id),
    // الصناديق مدفوعة سلفاً: ولا تحصيل على السائق.
    shipmentTotal: 0,
    retPay: false,
    shipmentContains: "صندوق أفكار",
    ...(parcel.notes ? { remarks: parcel.notes } : {})
  };

  try {
    const { status, body, fault } = await call("/api/Business/CreateShipmentConfirm", {
      method: "POST",
      body: JSON.stringify(payload)
    });

    if (status < 200 || status >= 300) {
      // 🔴 4xx = رفضوها، فأكيد ما انعملت. 5xx = ممكن تكون انعملت
      // وفشل الرد — وما إلهم حماية تكرار، فالإعادة بتعمل شحنة تانية.
      return {
        ok: false,
        error: `رود فينيتي ردّت ${status}: ${describe(body)}`,
        payload,
        created: status >= 500 ? "maybe" : "no"
      };
    }

    if (fault) {
      // 🔴 200 ومعها استثناء — مقاس على `UpdateShipmentStatus`. ما
      // منعرف إذا انعملت، فالقراءة هي اللي بتحسم.
      const found = await roadfnLookup(parcel.orderId);
      if (found) {
        return { ok: true, remoteId: String(found.ID ?? ""), tracking: parcel.orderId, duplicate: false, payload };
      }
      // 🔑 **«ما لقيت» و«ما قدرت أقرا» مش نفس الإشي.** القراءة اللي
      // فشلت بترجّع `undefined`، واللي اشتغلت وما لقيت بترجّع `null`.
      // خلطهن بيكتب «ما انعملت» على شحنة **موجودة** — ووسام بيعيد
      // الإرسال، وما إلهم حماية تكرار: صندوقين وفاتورة مضاعفة.
      return {
        ok: false,
        error: `رود فينيتي: ${fault}`,
        payload,
        created: found === null ? "no" : "maybe"
      };
    }

    // ✅ **القراءة بتقرّر مش الرد.** الرد عندهم بيرجّع صدى الحمولة
    // و`ID: null` حتى لما تنحفظ — فالمعرّف الحقيقي بينجاب بالباركود.
    const found = await roadfnLookup(parcel.orderId);
    const data = (body ?? {}) as Json;
    return {
      ok: true,
      remoteId: String(found?.ID ?? data.ID ?? ""),
      tracking: String(found?.ShipmentTrackingNo ?? parcel.orderId),
      duplicate: false,
      payload
    };
  } catch (error) {
    // 🔴 المهلة هون **مش** إذن لإعادة محاولة: الشحنة ممكن تكون انعملت
    // والرد ضاع، وما إلهم حماية تكرار — فإعادة عمياء = صندوقين
    // وفاتورة مضاعفة. بتنكتب «ما منعرف» وبتضل مقفولة لحد ما حدا يفحص.
    return {
      ok: false,
      error: error instanceof Error ? error.message : "انقطاع بالاتصال.",
      payload,
      created: "maybe"
    };
  }
}

function describe(body: unknown) {
  if (typeof body === "string") {
    return body.slice(0, 160);
  }
  const json = body as Json;
  if (json && typeof json === "object" && json.errors) {
    return JSON.stringify(json.errors).slice(0, 160);
  }
  return JSON.stringify(json ?? {}).slice(0, 160);
}

/**
 * قراءة شحنة بالباركود تبعنا — هاي اللي بتثبت إنها انعملت.
 *
 * 🔑 **تلات ردود مش اتنين:** الشحنة (`Json`) · `null` = قرأنا منهم وما
 * في شحنة بهالباركود · `undefined` = **ما قدرنا نقرا**. اللي بيستعملها
 * بيبني عليها قرار إعادة إرسال، و«ما قدرت أقرا» اللي بتنقرا «ما في»
 * بتطلّع صندوق تاني على نفس المنتسبة.
 */
export async function roadfnLookup(tracking: string): Promise<Json | null | undefined> {
  try {
    const { status, body } = await call(
      `/api/Business/GetShipmentsDetails?Barcode=${encodeURIComponent(tracking)}`
    );
    if (status !== 200 || !Array.isArray(body)) {
      return undefined;
    }
    // ⚠️ البحث عندهم بيرجّع قائمة، وما منعرف إذا بيطابق جزئي — فالصف
    // بينتقى بالباركود **بالحرف** مش بالموقع بالقائمة.
    const row = (body as Json[]).find((one) => String(one.ShipmentTrackingNo ?? "") === tracking);
    return row ?? null;
  } catch {
    return undefined;
  }
}
