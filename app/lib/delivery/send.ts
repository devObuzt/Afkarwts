import { getDb } from "@/app/lib/db";
import { CARRIERS, carrierRegions, type CarrierKey } from "./carriers";
import { groupByCarrier, planParcels, regionTally, type Parcel } from "./parcels";
import { shad1Configured, shad1KeyEnv, shad1Ping, shad1Send, type CarrierSend } from "./shad1";
import { roadfnConfigured, roadfnPing, roadfnSend } from "./roadfn";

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
};

const CLIENTS: Record<CarrierKey, Client> = {
  shad1: { configured: shad1Configured, send: shad1Send },
  roadfn: { configured: roadfnConfigured, send: roadfnSend }
};

type SentRow = { provider: string; order_id: string; remote_id: string; tracking: string; sent_at: string };

/** الطلبيات اللي انبعتت من قبل بنجاح — المفتاح `provider:orderId`. */
function alreadySent(formId: number) {
  const rows = getDb()
    .prepare(
      `SELECT provider, order_id, remote_id, tracking, sent_at
         FROM delivery_sends WHERE form_id = ? AND state = 'sent'`
    )
    .all(formId) as SentRow[];

  const map = new Map<string, SentRow>();
  for (const row of rows) {
    map.set(`${row.provider}:${row.order_id}`, row);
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
  /** انبعتوا من قبل — ما بينعاد إرسالهم. */
  done: Parcel[];
  tally: string;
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
    const all = ready.get(key) ?? [];
    const done = all.filter((parcel) => sent.has(`${key}:${parcel.orderId}`));
    const fresh = all.filter((parcel) => !sent.has(`${key}:${parcel.orderId}`));
    return {
      key,
      label: CARRIERS[key].label,
      regions: carrierRegions(key),
      configured: CLIENTS[key].configured(),
      env: key === "shad1" ? shad1KeyEnv() : "unknown",
      ready: fresh,
      done,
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
  failed: Array<{ name: string; town: string; error: string }>;
};

/**
 * الإرسال الفعلي.
 *
 * 🔴 **الفحص قبل كل شحنة بيصير من السجل، مش من الخطة.** الخطة
 * انحسبت قبل شوي؛ لو جلسة تانية بعتت بنفس اللحظة، الخطة بتكون
 * قديمة. فالسطر بينكتب **قبل** الاتصال — والفهرس الفريد الجزئي هو
 * اللي بيرفض التاني، فالتضارب بينكسر عند القاعدة مش عند الشركة.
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
        failed: [{ name: "—", town: "—", error: "الاعتمادات مش مركّبة" }]
      });
      continue;
    }

    const outcome: SendOutcome = { carrier: key, label: carrier.label, sent: 0, duplicates: 0, failed: [] };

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

      const result = await CLIENTS[key].send(parcel);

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

      // فشلت: السطر بينزل لـfailed، فالفهرس الجزئي بيفتح الإعادة.
      db.prepare(
        `UPDATE delivery_sends SET state = 'failed', error = ?, payload = ?
          WHERE provider = ? AND order_id = ? AND state = 'sent'`
      ).run(result.error, JSON.stringify(result.payload), key, parcel.orderId);
      outcome.failed.push({ name: parcel.name, town: parcel.town, error: result.error });
    }

    outcomes.push(outcome);
  }

  return outcomes;
}
