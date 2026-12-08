"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * إرسال الدفعة لشركات التوصيل.
 *
 * 🔑 **ثلاث شاشات، والإرسال بالتالتة.** الكبسة بتفتح معاينة بتجيب من
 * الخادم: مين بيروح لأي شركة، مين انبعت من قبل، ومين موقوف وليش. بعدها
 * «التالي» بتوقف على شاشة تأكيد بتعيد الأرقام، وبس هديك بتبعت.
 *
 * ليش تلاتة ومش وحدة: هاي الكبسة بتطلّع أسماء وتلفونات وعناوين دفعة
 * كاملة لشركة برّا. 44 شحنة غلط ما إلها زر رجوع — ولا عند شدوان ولا
 * عند رود فينيتي (وهديك بتعمل شحنة جديدة كل استدعاء، بلا أي حماية).
 */

type CarrierView = {
  key: string;
  label: string;
  regions: string;
  configured: boolean;
  env: string;
  ready: number;
  done: number;
  unresolved: Array<{ name: string; town: string; orderId: string }>;
  statuses: Array<{ status: string; n: number }>;
  tally: Array<{ label: string; n: number }>;
};

type Plan = {
  groupName: string;
  carriers: CarrierView[];
  blocked: Array<{ name: string; town: string; problems: string[] }>;
  warnings: Array<{ submissionId: number; name: string; town: string; notes: string[] }>;
};

type Outcome = {
  carrier: string;
  label: string;
  sent: number;
  duplicates: number;
  failed: Array<{ name: string; town: string; error: string }>;
  unknown: Array<{ name: string; town: string; orderId: string; error: string }>;
};

const STATUS_LABEL: Record<string, string> = {
  waiting: "بانتظار الاستلام",
  picked_up: "انستلمت من المحل",
  in_storage: "بالمخزن",
  on_the_way: "بالطريق",
  delivered: "انسلّمت",
  postponed: "انتأجّلت",
  failed: "فشل التسليم",
  cancelled: "انلغت"
};

/**
 * شارة البيئة — **لون مش سطر رمادي تاني.**
 *
 * الفرق بين «الشحنات ما بتوصل حدا» و«بتوصل فعلاً» هو أهم
 * معلومة بالشاشة، فما بتضل بنفس حجم ولون باقي الملاحظات.
 */
const ENV_BADGE: Record<string, { text: string; tone: string }> = {
  test: { text: "بيئة تجريبية · ما بتوصل حدا", tone: "warn" },
  live: { text: "بيئة حقيقية · بتوصل فعلاً", tone: "live" },
  missing: { text: "المفتاح مش مركّب", tone: "off" },
  unknown: { text: "شكل المفتاح مش معروف", tone: "off" }
};

function envBadge(carrier: CarrierView) {
  if (!carrier.configured) {
    return { text: "الاعتمادات مش مركّبة", tone: "off" };
  }
  return ENV_BADGE[carrier.env] ?? null;
}

export function SendToCarriers({ formId }: { formId: number }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const [step, setStep] = useState<"pick" | "confirm" | "done">("pick");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/delivery?formId=${formId}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.error ?? "فشل جلب المعاينة.");
      }
      setPlan(body as Plan);
      // اللي إلو شحنات جاهزة ومركّب بينعلّم لحاله — الباقي لأ.
      setPicked(
        (body as Plan).carriers.filter((one) => one.configured && one.ready > 0).map((one) => one.key)
      );
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "فشل جلب المعاينة.");
    } finally {
      setBusy(false);
    }
  }, [formId]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function start() {
    setStep("pick");
    setOutcomes([]);
    setError("");
    setPlan(null);
    setOpen(true);
    void load();
  }

  async function send() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/delivery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ formId, carriers: picked, go: true })
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.error ?? "فشل الإرسال.");
      }
      setOutcomes(body.outcomes as Outcome[]);
      setStep("done");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "فشل الإرسال.");
    } finally {
      setBusy(false);
    }
  }

  const chosen = (plan?.carriers ?? []).filter((one) => picked.includes(one.key));
  const total = chosen.reduce((sum, one) => sum + one.ready, 0);

  return (
    <>
      <button className="crmBtn primary" onClick={start} type="button">
        أرسلي لشركات التوصيل
      </button>

      {open &&
        mounted &&
        createPortal(
          /* 🔴 الغلاف `crm` إجباري هون: البورتال بينزل على `document.body`
             يعني **برّا** غلاف `.crm`، وكل قواعد النافذة مكتوبة
             `.crm .crmModal…`. بلاه النافذة بتنفتح فعلاً بس بلا ولا
             ستايل — بتنرسم بآخر الصفحة بلا `position: fixed` فما
             بتبيّن، والكبسة بتبيّن «ما بتتجاوب». */
          <div className="crm crmPortal">
            <div className="crmModalWrap" onClick={(event) => event.target === event.currentTarget && setOpen(false)}>
              <div aria-modal="true" className="crmModal" onClick={(event) => event.stopPropagation()} role="dialog">
              {step === "pick" && (
                <>
                  <h3>لمين بدنا نبعت؟</h3>
                  <p className="crmModalWho">
                    {plan ? `دفعة ${plan.groupName}` : "عم نحسب…"}
                  </p>

                  {plan?.carriers.map((carrier) => {
                    const badge = envBadge(carrier);
                    const on = picked.includes(carrier.key);
                    const usable = carrier.configured && carrier.ready > 0;
                    return (
                      <label
                        className={`dlvCard${on ? " on" : ""}${usable ? "" : " off"}`}
                        key={carrier.key}
                      >
                        <input
                          checked={on}
                          disabled={!usable}
                          onChange={(event) =>
                            setPicked((current) =>
                              event.target.checked
                                ? [...current, carrier.key]
                                : current.filter((key) => key !== carrier.key)
                            )
                          }
                          type="checkbox"
                        />
                        <span className="dlvBody">
                          <span className="dlvHead">
                            <span className="dlvName">{carrier.label}</span>
                            <span className="dlvCount">{carrier.ready} شحنة</span>
                          </span>

                          {carrier.tally.length > 0 ? (
                            <span className="dlvChips">
                              {carrier.tally.map((one) => (
                                <span className="dlvChip" key={one.label}>
                                  {one.label} <b>{one.n}</b>
                                </span>
                              ))}
                            </span>
                          ) : (
                            <span className="dlvNote">
                              ولا شحنة بهاي الدفعة · بتغطي {carrier.regions}
                            </span>
                          )}

                          {badge && <span className={`dlvBadge ${badge.tone}`}>{badge.text}</span>}

                          {carrier.done > 0 && (
                            <span className="dlvNote">
                              {carrier.done} انبعتوا من قبل — ما بينعاد إرسالهم
                            </span>
                          )}

                          {carrier.statuses.length > 0 && (
                            <span className="dlvNote">
                              وصلنا من الشركة:{" "}
                              {carrier.statuses
                                .map((row) => `${STATUS_LABEL[row.status] ?? row.status} ${row.n}`)
                                .join(" · ")}
                            </span>
                          )}

                          {carrier.unresolved.length > 0 && (
                            <span className="dlvNote warn">
                              {carrier.unresolved.length} نتيجتهم مجهولة — مقفولين لحد ما تفحصيهم عند
                              الشركة
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })}

                  {plan && plan.blocked.length > 0 && (
                    <div className="dlvAside stop">
                      <span className="dlvAsideHead">
                        {plan.blocked.length === 1
                          ? "واحد موقوف — ما بينبعت لحد ما ينتصلّح"
                          : `${plan.blocked.length} موقوفين — ما بينبعتوا لحد ما ينتصلّحوا`}
                      </span>
                      <ul className="dlvAsideList">
                        {plan.blocked.slice(0, 8).map((row, at) => (
                          <li key={at}>
                            {row.name || "بلا اسم"} ({row.town || "بلا بلد"}) — {row.problems.join(" · ")}
                          </li>
                        ))}
                        {plan.blocked.length > 8 && <li>و{plan.blocked.length - 8} غيرهم…</li>}
                      </ul>
                    </div>
                  )}

                  {plan && plan.warnings.length > 0 && (
                    <div className="dlvAside">
                      <span className="dlvAsideHead">
                        {plan.warnings.length === 1
                          ? "عنوان واحد بدّه نظرة — بينبعت زي ما هو"
                          : `${plan.warnings.length} عناوين بدها نظرة — بتنبعت زي ما هي`}
                      </span>
                      <ul className="dlvAsideList">
                        {plan.warnings.slice(0, 5).map((row) => (
                          <li key={row.submissionId}>
                            {row.name || "بلا اسم"} ({row.town}) — {row.notes.join(" · ")}
                          </li>
                        ))}
                        {plan.warnings.length > 5 && (
                          <li>و{plan.warnings.length - 5} غيرهم…</li>
                        )}
                      </ul>
                    </div>
                  )}

                  {error && <p style={{ color: "var(--clay)", fontSize: 13 }}>{error}</p>}

                  <div className="crmModalRow">
                    <button
                      className="crmBtn primary"
                      disabled={busy || picked.length === 0 || total === 0}
                      onClick={() => setStep("confirm")}
                      type="button"
                    >
                      التالي
                    </button>
                    <button className="crmBtn quiet" onClick={() => setOpen(false)} type="button">
                      إلغاء
                    </button>
                  </div>
                </>
              )}

              {step === "confirm" && (
                <>
                  <h3>تأكيد الإرسال</h3>
                  <p className="crmModalWho">
                    {total} شحنة بتنبعت هلق. أسماء وتلفونات وعناوين بتطلع لشركة برّا، وما في زر رجوع.
                  </p>
                  {chosen.map((carrier) => {
                    const badge = envBadge(carrier);
                    return (
                      <div className="dlvCard still" key={carrier.key}>
                        <span className="dlvBody">
                          <span className="dlvHead">
                            <span className="dlvName">{carrier.label}</span>
                            <span className="dlvCount">{carrier.ready} شحنة</span>
                          </span>
                          {carrier.tally.length > 0 && (
                            <span className="dlvChips">
                              {carrier.tally.map((one) => (
                                <span className="dlvChip" key={one.label}>
                                  {one.label} <b>{one.n}</b>
                                </span>
                              ))}
                            </span>
                          )}
                          {badge && <span className={`dlvBadge ${badge.tone}`}>{badge.text}</span>}
                        </span>
                      </div>
                    );
                  })}

                  {error && <p style={{ color: "var(--clay)", fontSize: 13 }}>{error}</p>}

                  <div className="crmModalRow">
                    <button className="crmBtn primary" disabled={busy} onClick={send} type="button">
                      {busy ? "عم نبعت…" : `ابعتي ${total} شحنة`}
                    </button>
                    <button className="crmBtn quiet" disabled={busy} onClick={() => setStep("pick")} type="button">
                      رجوع
                    </button>
                  </div>
                </>
              )}

              {step === "done" && (
                <>
                  <h3>انبعتت</h3>
                  <ul className="crmModalList">
                    {outcomes.map((one) => (
                      <li key={one.carrier}>
                        {one.label}: {one.sent} انبعتت
                        {one.duplicates > 0 ? ` · ${one.duplicates} كانت مبعوتة` : ""}
                        {one.failed.length > 0 ? ` · ${one.failed.length} فشلت` : ""}
                        {one.unknown.length > 0 ? ` · ${one.unknown.length} نتيجتهم مجهولة` : ""}
                      </li>
                    ))}
                  </ul>

                  {outcomes.some((one) => one.unknown.length > 0) && (
                    <>
                      <p className="crmModalWho" style={{ color: "var(--clay)" }}>
                        🔴 نتيجتهم مجهولة — الشحنة ممكن تكون انعملت والرد ضاع. ما بينعاد إرسالهم
                        لحد ما تفحصيهم عند الشركة بالمعرّف:
                      </p>
                      <ul className="crmModalList">
                        {outcomes.flatMap((one) =>
                          one.unknown.map((row) => (
                            <li key={`${one.carrier}-${row.orderId}`}>
                              {row.name} ({row.town}) — <code>{row.orderId}</code> — {row.error}
                            </li>
                          ))
                        )}
                      </ul>
                    </>
                  )}

                  {outcomes.some((one) => one.failed.length > 0) && (
                    <>
                      <p className="crmModalWho" style={{ color: "var(--clay)" }}>
                        اللي فشلوا — بتقدري تعيدي الإرسال بعد ما ينتصلّحوا:
                      </p>
                      <ul className="crmModalList">
                        {outcomes.flatMap((one) =>
                          one.failed.map((row, at) => (
                            <li key={`${one.carrier}-${at}`}>
                              {row.name} ({row.town}) — {row.error}
                            </li>
                          ))
                        )}
                      </ul>
                    </>
                  )}

                  <div className="crmModalRow">
                    <button className="crmBtn primary" onClick={() => setOpen(false)} type="button">
                      تمام
                    </button>
                  </div>
                </>
              )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
