import { getDb } from "@/app/lib/db";
import { CARRIERS, carrierRegions, type CarrierKey } from "./carriers";
import { groupByCarrier, planParcels, regionTally, type Parcel } from "./parcels";
import { shad1Configured, shad1KeyEnv, shad1Ping, shad1Send, type CarrierSend } from "./shad1";
import { roadfnConfigured, roadfnPing, roadfnSend } from "./roadfn";
import { statusTally } from "./inbound";

/**
 * إرسال الدفعة لشركات التوصيل.
 *
 * 🔑 **المعاينة هي الافتراضي.** بلا `go` ما بينفتح ولا اتصال — نفس
 * منطق `pub` و`wa` و`gads_edit`: الكبسة الأولى بتوصف شو رح يصير،
 * والتانية بتعمله. إرسال 44 شحنة غلط ما إلو زر رجوع.
 */

type Client = {
  configured: () => boolean;
  send: (parcel: Parcel) => Promise<CarrierSend>;
  /**
   * الشركة بتتعرّف على التكرار بنفس `order_id`؟
   *
   * 🔑 **هاد اللي بيحدّد شو بيصير لما الرمية تنقطع**، مش «فشلت ولا
   * لأ». شدوان بترجّع نفس `package_id` مع `duplicate: true`
   * (انفحص على بيئتهم 07.12.2026) — فانقطاع شبكة عندها **ما بيخلّي
   * الحالة مجهولة**: الإعادة بتصلّح السجل لحالها. رود فينيتي بلا أي
   * حماية، فكل انقطاع عندها لازم يضل مقفول.
   */
  idempotent: boolean;
};

const CLIENTS: Record<CarrierKey, Client> = {
  shad1: { configured: shad1Configured, send: shad1Send, idempotent: true },
  roadfn: { configured: roadfnConfigured, send: roadfnSend, idempotent: false }
};

type SentRow = {
  provider: string;
  order_id: string;
  remote_id: string;
  tracking: string;
  sent_at: string;
  state: string;
  env: string;
};

/**
 * الطلبيات المقفولة ضد الإعادة (ناجحة أو مجهولة).
 *
 * 🔴 **المفتاح فيه البيئة** — `provider:env:orderId`. إرسال على
 * المفتاح التجريبي ما بيقفل الإرسال الحقيقي: لو قفله، بتبدّل للمفتاح
 * الحقيقي وبتكبس «ابعتي» وبتطلعلك «انبعتوا من قبل» وولا صندوق بيوصل.
 */
function alreadySent(formId: number) {
  // 🔑 «ما منعرف» بتنحسب مبعوتة هون كمان: هي مقفولة ضد الإعادة، فلازم
  // ما تطلع «جاهزة» بالشاشة وتغرّي بكبسة تانية.
  const rows = getDb()
    .prepare(
      `SELECT provider, order_id, remote_id, tracking, sent_at, state, env
         FROM delivery_sends WHERE form_id = ? AND state <> 'failed'`
    )
    .all(formId) as SentRow[];

  const map = new Map<string, SentRow>();
  for (const row of rows) {
    map.set(`${row.provider}:${row.env}:${row.order_id}`, row);
  }
  return map;
}

export type CarrierPlan = {
  key: CarrierKey;
  label: string;
  regions: string;
  configured: boolean;
  env: string;
  /** جاهزين للإرسال: ما إلهم مشاكل وما انبعتوا من قبل. */
  ready: Parcel[];
  /** انبعتوا بنجاح من قبل — ما بينعاد إرسالهم. */
  done: Parcel[];
  /**
   * 🔴 مبعوتين بنتيجة مجهولة. مقفولين ضد الإعادة بالمقصود — بدهم
   * فحص عند الشركة قبل أي قرار، مش كبسة تانية.
   */
  unresolved: Parcel[];
  /** آخر حالة وصلت من الشركة لكل شحنة، مجمّعة. */
  statuses: Array<{ status: string; n: number }>;
  tally: Array<{ label: string; n: number }>;
};

export type DeliveryPlan = {
  formId: number;
  formName: string;
  groupName: string;
  carriers: CarrierPlan[];
  /** موقوفين: بلد بلا منطقة، أو تلفون/عنوان ناقص. */
  blocked: Array<{ parcel: Parcel; problems: string[] }>;
  warnings: Array<{ submissionId: number; name: string; town: string; notes: string[] }>;
};

/** شو رح ينبعت — بلا أي اتصال بالشركات. */
export function deliveryPlan(formId: number): DeliveryPlan | null {
  const plan = planParcels(formId);
  if (!plan) {
    return null;
  }

  const { ready, blocked } = groupByCarrier(plan);
  const sent = alreadySent(formId);

  const carriers = (Object.keys(CARRIERS) as CarrierKey[]).map((key) => {
    const env = key === "shad1" ? shad1KeyEnv() : "unknown";
    const all = ready.get(key) ?? [];
    const held = (parcel: Parcel) => sent.get(`${key}:${env}:${parcel.orderId}`);
    const done = all.filter((parcel) => held(parcel)?.state === "sent");
    const unresolved = all.filter((parcel) => held(parcel)?.state === "unknown");
    const fresh = all.filter((parcel) => held(parcel) === undefined);
    return {
      key,
      label: CARRIERS[key].label,
      regions: carrierRegions(key),
      configured: CLIENTS[key].configured(),
      env,
      ready: fresh,
      done,
      unresolved,
      statuses: statusTally(formId, key),
      tally: regionTally(fresh)
    };
  });

  return {
    formId,
    formName: plan.formName,
    groupName: plan.groupName,
    carriers,
    blocked: blocked.map((parcel) => ({
      parcel,
      problems: parcel.problems.length > 0 ? parcel.problems : ["ولا شركة بتغطّي منطقتها"]
    })),
    warnings: [...plan.warnings].map(([submissionId, notes]) => {
      const parcel = plan.parcels.find((one) => one.submissionId === submissionId);
      return { submissionId, name: parcel?.name ?? "", town: parcel?.town ?? "", notes };
    })
  };
}

/** فحص الربط بكل شركة مخوّلة — قراءة فقط. */
export async function deliveryChecks() {
  const checks: Array<{ key: CarrierKey; label: string; ok: boolean; detail: string }> = [];

  for (const key of Object.keys(CARRIERS) as CarrierKey[]) {
    if (!CLIENTS[key].configured()) {
      checks.push({ key, label: CARRIERS[key].label, ok: false, detail: "الاعتمادات مش مركّبة" });
      continue;
    }
    const result = key === "shad1" ? await shad1Ping() : await roadfnPing();
    checks.push({
      key,
      label: CARRIERS[key].label,
      ok: result.ok,
      detail: result.ok ? `${result.storeName}${"env" in result && result.env ? ` · ${result.env}` : ""}` : result.error
    });
  }
  return checks;
}

export type SendOutcome = {
  carrier: CarrierKey;
  label: string;
  sent: number;
  duplicates: number;
  /** أكيد ما انعملت — بتقدر تنعاد بعد التصليح. */
  failed: Array<{ name: string; town: string; error: string }>;
  /**
   * 🔴 ما منعرف إذا انعملت. مقفولة ضد الإعادة بالمقصود، وبدها حدا
   * يفحصها عند الشركة بالـ`ShipmentTrackingNo` قبل أي قرار.
   */
  unknown: Array<{ name: string; town: string; orderId: string; error: string }>;
};

/**
 * الإرسال الفعلي.
 *
 * 🔴 **الفحص قبل كل شحنة بيصير من السجل، مش من الخطة.** الخطة
 * انحسبت قبل شوي؛ لو جلسة تانية بعتت بنفس اللحظة، الخطة بتكون
 * قديمة. فالسطر بينكتب **قبل** الاتصال — والفهرس الفريد الجزئي هو
 * اللي بيرفض التاني، فالتضارب بينكسر عند القاعدة مش عند الشركة.
 *
 * 🔑 **وعند الفشل الحالة بتتحدّد من `created` مش من «فشلت».** فشل
 * بنتيجة مجهولة بينكتب `unknown` وبيضل **مقفول** ضد الإعادة. أول
 * نسخة كانت بتكتب `failed` على كل فشل، والـ`failed` بتفتح الفهرس —
 * فمهلة وحدة عند رود فينيتي كانت تكفي عشان الكبسة التانية تعمل
 * صندوق تاني لنفس المرأة. وهاد بالضبط اللي السجل موجود يمنعه.
 */
export async function sendToCarriers(options: {
  formId: number;
  carriers: CarrierKey[];
  userId: number | null;
}): Promise<SendOutcome[]> {
  const plan = deliveryPlan(options.formId);
  if (!plan) {
    throw new Error("الاستمارة غير موجودة.");
  }

  const db = getDb();
  const outcomes: SendOutcome[] = [];

  for (const key of options.carriers) {
    const carrier = plan.carriers.find((one) => one.key === key);
    if (!carrier || !carrier.configured) {
      outcomes.push({
        carrier: key,
        label: CARRIERS[key].label,
        sent: 0,
        duplicates: 0,
        failed: [{ name: "—", town: "—", error: "الاعتمادات مش مركّبة" }],
        unknown: []
      });
      continue;
    }

    const outcome: SendOutcome = {
      carrier: key,
      label: carrier.label,
      sent: 0,
      duplicates: 0,
      failed: [],
      unknown: []
    };

    for (const parcel of carrier.ready) {
      // الحجز: السطر بينكتب أول إشي. لو جلسة تانية حجزته، الفهرس
      // بيرفض وبنعدّي — ولا شحنة مكرّرة عند رود فينيتي.
      try {
        db.prepare(
          `INSERT INTO delivery_sends (form_id, submission_id, provider, order_id, state, env, sent_by)
           VALUES (?, ?, ?, ?, 'sent', ?, ?)`
        ).run(options.formId, parcel.submissionId, key, parcel.orderId, carrier.env, options.userId);
      } catch {
        outcome.duplicates += 1;
        continue;
      }

      // 🔴 **الرمية لازم تنمسك هون.** `roadfnSend` بتمسك جوّاتها بس
      // `shad1Send` لأ — فانقطاع شبكة كان بيطيّر الحلقة كلها، والسطر
      // بيضل محجوز `state='sent'` بلا ولا شحنة. وبما إنّ الفهرس
      // الفريد بيمسك `state <> 'failed'`، الإعادة بتنقرا **مكرّرة**
      // وبتنشال بصمت: صندوق ما بيوصل أبداً وولا رسالة بالشاشة.
      // وباقي الدفعة كمان كان بيضيع معها.
      let result: CarrierSend;
      try {
        result = await CLIENTS[key].send(parcel);
      } catch (error) {
        // 🔑 **و«ما منعرف» بتتحدّد من الشركة مش من الرمية.** أول
        // تصليح كان بيكتب `maybe` على كل انقطاع — فانقطاع شبكة
        // بثانية وحدة عند **شدوان** كان بيقفل الشحنة للأبد وبدّه
        // إنسان يفحصها، بينما شدوان بتتعرّف على التكرار فالإعادة
        // بنفس المعرّف آمنة ومثبتة. هاد نفس خلط السؤالين اللي
        // `CarrierSend` موجود يفصله.
        result = {
          ok: false,
          error: error instanceof Error ? error.message : "انقطاع بالاتصال.",
          payload: {},
          created: CLIENTS[key].idempotent ? "no" : "maybe"
        };
      }

      if (result.ok) {
        db.prepare(
          `UPDATE delivery_sends SET remote_id = ?, tracking = ?, payload = ?
            WHERE provider = ? AND order_id = ? AND state = 'sent'`
        ).run(result.remoteId, result.tracking, JSON.stringify(result.payload), key, parcel.orderId);
        if (result.duplicate) {
          outcome.duplicates += 1;
        } else {
          outcome.sent += 1;
        }
        continue;
      }

      // فشلت. الحالة من `created`: «أكيد ما انعملت» بتفتح الإعادة،
      // و«ممكن انعملت» بتضل مقفولة لحد ما يفحصها إنسان.
      const state = result.created === "maybe" ? "unknown" : "failed";
      db.prepare(
        `UPDATE delivery_sends SET state = ?, error = ?, payload = ?
          WHERE provider = ? AND order_id = ? AND state = 'sent'`
      ).run(state, result.error, JSON.stringify(result.payload), key, parcel.orderId);

      if (state === "unknown") {
        outcome.unknown.push({
          name: parcel.name,
          town: parcel.town,
          orderId: parcel.orderId,
          error: result.error
        });
      } else {
        outcome.failed.push({ name: parcel.name, town: parcel.town, error: result.error });
      }
    }

    outcomes.push(outcome);
  }

  return outcomes;
}
