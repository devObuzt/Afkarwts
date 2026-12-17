"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";

/**
 * ضمّ منتسبين لمسار شغّال — وحدة أو دفعة.
 *
 * 🔑 **ولا إضافة بتصير قبل ما تنعرض.** المسار بيبعت واتساب، والرقم
 * الغلط أو الاسم المكرر بيصير رسالة لحدا تاني — وما إلها زر رجوع. فكل
 * مسار بيمرق بشاشة مراجعة: مين جديدة، مين موجودة، مين على المسار خلص،
 * وشو رح يوصلها من اللي فات.
 *
 * ⚠️ **والتكرار قرار مش تحذير.** الرقم هو الهوية بالقاعدة وبالواتساب،
 * فما بينفع صفّين عليه — الشاشة بتعرض الخيارات الحقيقية بدل ما تضيف
 * بصمت فوق وحدة قديمة.
 */

type RowPlan = {
  index: number;
  raw: string;
  name: string;
  city: string;
  phone: string;
  problem: string | null;
  existing: { memberId: number; name: string; city: string; onPath: boolean; state: string | null } | null;
};

type PathAction = { key: string; kind: "step" | "form"; stepId: number | null; label: string; note: string };

type GroupOption = { id: number; name: string; count: number };

type Product = { key: string; label: string; detail: string; kind: "path" | "addon"; marks?: string[] };

/** نفس تلميح شاشة التحويل: العمود اللي رح ينتعلّم بينقال قبل الكبسة. */
function marksHint(product: Product) {
  return product.marks?.length ? `بيعلّم ${product.marks.join(" و")} بتقرير الاستمارات` : "";
}

type PaymentCandidate = {
  id: number;
  paidOn: string;
  amount: number;
  clientName: string;
  clientPhone: string;
  matchedBy: "phone" | "name";
  takenBy: { id: number; name: string } | null;
};

/**
 * اللي بيلزم شاشتَي الدفع والمنتَج — بيجي مع المعاينة، وبس لما يكون
 * السطر واحد.
 */
type Single = {
  memberId: number | null;
  hebrewName: string;
  products: Product[];
  maySeeIncome: boolean;
  payments: PaymentCandidate[];
};

/** نفس لائحة `ConvertToMember` — وسيلة الدفع كما بتنكتب بمورنينج. */
const METHODS: Array<{ code: number; label: string }> = [
  { code: 1, label: "نقداً" },
  { code: 2, label: "شيك" },
  { code: 3, label: "بطاقة" },
  { code: 4, label: "حوالة" },
  { code: 5, label: "بِت / أبل پاي" }
];

type Decision = "use" | "replace" | "both" | "skip";

type Outcome = {
  added: number;
  updated: number;
  skipped: number;
  queued: number;
  /** صفوف جديدة انفتحت بتقرير الاستمارات. */
  registered?: number;
  problems: Array<{ name: string; phone: string; error: string }>;
  /** التحويل لمنتسب، لما ينطلب مع الضمّ. */
  converted?: { labels: string[]; linkedPayment: boolean; marked?: string[] } | null;
  /** الضمّ نجح والتحويل لأ — بينعرض بدل ما ينبلع. */
  convertError?: string | null;
};

const DECISIONS: Array<{ key: Decision; label: string; note: string }> = [
  { key: "use", label: "خلّي القديم", note: "ما منلمس بياناته — بس بينضمّ للمسار إذا مش عليه." },
  { key: "replace", label: "الجديد محلّه", note: "الاسم والبلد بينتحدّثوا من السطر الجديد." },
  { key: "both", label: "الاثنين", note: "الرقم واحد فالصفّ واحد — والاسم التاني بينكتب جنبه بالملاحظات." },
  { key: "skip", label: "تجاهل", note: "السطر ما بينضاف أبداً." }
];

/**
 * «سلام حاج, 0526993229, مجد الكروم» — أو مفصولة بتاب من إكسل.
 *
 * 🔑 **الرقم بينعرف من الأرقام مش من مكانه.** اللصق بيجي بترتيبات
 * مختلفة (اسم ثم رقم، رقم ثم اسم)، فالخانة اللي فيها 7 أرقام فأكتر
 * هي التلفون، واللي بقي اسم وبلد بترتيبهن.
 */
function parsePaste(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const cells = line
        .split(/\t|,|;|\s{2,}/)
        .map((cell) => cell.trim())
        .filter(Boolean);
      const phoneAt = cells.findIndex((cell) => (cell.match(/\d/g) ?? []).length >= 7);
      const phone = phoneAt >= 0 ? cells[phoneAt] : "";
      const rest = cells.filter((_, index) => index !== phoneAt);
      return { name: rest[0] ?? "", phone: phone || line, city: rest[1] ?? "" };
    });
}

export function AddMembers({ journeyId }: { journeyId: number }) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<"one" | "bulk" | null>(null);
  const [step, setStep] = useState<"input" | "review" | "pay" | "product" | "done">("input");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [one, setOne] = useState({ name: "", phone: "", city: "" });
  const [source, setSource] = useState<"group" | "paste">("group");
  const [groupId, setGroupId] = useState("");
  const [paste, setPaste] = useState("");
  const [groups, setGroups] = useState<GroupOption[]>([]);

  const [rows, setRows] = useState<RowPlan[]>([]);
  const [actions, setActions] = useState<PathAction[]>([]);
  const [decisions, setDecisions] = useState<Record<number, Decision>>({});
  const [picked, setPicked] = useState<string[]>([]);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  // الدفع والمنتَج — نفس خطوات «تحويل لمنتسب»، وبتنعرض للواحد وبس.
  const [single, setSingle] = useState<Single | null>(null);
  const [hebrew, setHebrew] = useState("");
  const [paid, setPaid] = useState<boolean | null>(null);
  const [method, setMethod] = useState<number | null>(null);
  const [paymentId, setPaymentId] = useState<number | null>(null);
  const [products, setProducts] = useState<string[]>([]);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!mode) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMode(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode]);

  const open = useCallback(
    async (which: "one" | "bulk") => {
      setMode(which);
      setStep("input");
      setError("");
      setOutcome(null);
      setRows([]);
      setSingle(null);
      setHebrew("");
      setPaid(null);
      setMethod(null);
      setPaymentId(null);
      setProducts([]);
      try {
        const response = await fetch(`/api/journeys/${journeyId}/members`);
        const body = await response.json();
        if (response.ok) {
          setGroups(body.groups ?? []);
          setActions(body.actions ?? []);
        }
      } catch {
        // اللائحة بتتجاب كمان مع المعاينة — الفشل هون مش قاطع.
      }
    },
    [journeyId]
  );

  async function preview() {
    setBusy(true);
    setError("");
    try {
      const payload =
        mode === "one"
          ? { preview: true, rows: [one] }
          : source === "group"
            ? { preview: true, groupId: Number(groupId) }
            : { preview: true, rows: parsePaste(paste) };

      const response = await fetch(`/api/journeys/${journeyId}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.error ?? "فشلت المعاينة.");
      }
      const planned = body.rows as RowPlan[];
      setRows(planned);
      setActions(body.actions as PathAction[]);
      // كل اللي عملـه المسار معلّم افتراضياً — القرار هو الشيل.
      setPicked((body.actions as PathAction[]).map((action) => action.key));
      setDecisions(Object.fromEntries(planned.map((row) => [row.index, "use" as Decision])));
      const context = (body.single ?? null) as Single | null;
      setSingle(context);
      setHebrew(context?.hebrewName ?? "");
      setStep("review");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "فشلت المعاينة.");
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/journeys/${journeyId}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows: rows.map((row) => ({
            name: row.name,
            phone: row.raw,
            city: row.city,
            decision: decisions[row.index] ?? "use"
          })),
          steps: picked
            .filter((key) => key.startsWith("step:"))
            .map((key) => Number(key.slice(5)))
            .filter((id) => Number.isInteger(id)),
          formLink: picked.includes("form"),
          // بلا منتَج = بلا تحويل. الضمّ لحاله بيضل يشتغل زي ما كان،
          // فالمسار السريع «ضيفه وبس» ما انكسر.
          convert: products.length
            ? { paid: paid === true, method, paymentId, products, hebrewName: hebrew.trim() }
            : undefined
        })
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.error ?? "فشلت الإضافة.");
      }
      setOutcome(body as Outcome);
      setStep("done");
      router.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "فشلت الإضافة.");
    } finally {
      setBusy(false);
    }
  }

  const usable = rows.filter((row) => !row.problem && (decisions[row.index] ?? "use") !== "skip");
  const joining = usable.filter((row) => !row.existing?.onPath).length;
  // اللي على المسار خلص وقراره «الجديد محلّه» أو «الاثنين» — بتتعدّل
  // بياناته بلا ما ينضمّ، فعدّه مع الداخلين بيكذب على اللي بيكبس.
  const touching = usable.filter(
    (row) => row.existing?.onPath && ["replace", "both"].includes(decisions[row.index] ?? "use")
  ).length;
  const out = rows.length - usable.length;
  const steps = picked.filter((key) => key.startsWith("step:")).length;
  const ready =
    mode === "one"
      ? one.phone.trim().length > 0
      : source === "group"
        ? Boolean(groupId)
        : parsePaste(paste).length > 0;

  return (
    <>
      <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className="crmBtn" onClick={() => void open("one")} type="button">
          أضف منتسب
        </button>
        <button className="crmBtn" onClick={() => void open("bulk")} type="button">
          أضف مجموعة
        </button>
      </span>

      {mode &&
        mounted &&
        createPortal(
          /* الغلاف `crm` إجباري: البورتال بينزل على `document.body` برّا
             غلاف الصفحة، وكل قواعد النافذة مكتوبة `.crm .crmModal…`. */
          <div className="crm crmPortal">
            <div className="crmModalWrap" onClick={(event) => event.target === event.currentTarget && setMode(null)}>
              <div
                aria-modal="true"
                className={`crmModal${step === "review" ? " wide" : ""}`}
                onClick={(event) => event.stopPropagation()}
                role="dialog"
              >
                {step === "input" && (
                  <>
                    <h3>{mode === "one" ? "منتسب جديد على المسار" : "دفعة جديدة على المسار"}</h3>

                    {mode === "one" ? (
                      <div className="addGrid">
                        <label>
                          <span>الاسم</span>
                          <input
                            onChange={(event) => setOne({ ...one, name: event.target.value })}
                            placeholder="سلام حاج"
                            value={one.name}
                          />
                        </label>
                        <label>
                          <span>الرقم</span>
                          <input
                            inputMode="tel"
                            onChange={(event) => setOne({ ...one, phone: event.target.value })}
                            placeholder="0526993229"
                            value={one.phone}
                          />
                        </label>
                        <label>
                          <span>البلد</span>
                          <input
                            onChange={(event) => setOne({ ...one, city: event.target.value })}
                            placeholder="مجد الكروم"
                            value={one.city}
                          />
                        </label>
                      </div>
                    ) : (
                      <>
                        <div className="addTabs">
                          <button
                            className={`crmBtn quiet${source === "group" ? " on" : ""}`}
                            onClick={() => setSource("group")}
                            type="button"
                          >
                            من مجموعة
                          </button>
                          <button
                            className={`crmBtn quiet${source === "paste" ? " on" : ""}`}
                            onClick={() => setSource("paste")}
                            type="button"
                          >
                            ألصق قائمة
                          </button>
                        </div>

                        {source === "group" ? (
                          <label className="addField">
                            <span>المجموعة</span>
                            <select onChange={(event) => setGroupId(event.target.value)} value={groupId}>
                              <option value="">اختاري مجموعة…</option>
                              {groups.map((group) => (
                                <option key={group.id} value={group.id}>
                                  {group.name} · {group.count}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : (
                          <label className="addField">
                            <span>سطر لكل واحد — الاسم والرقم والبلد</span>
                            <textarea
                              onChange={(event) => setPaste(event.target.value)}
                              placeholder={"سلام حاج, 0526993229, مجد الكروم\nريم خطيب\t0509999999\tطمرة"}
                              rows={8}
                              value={paste}
                            />
                            <small className="crmNote">
                              {paste.trim() ? `${parsePaste(paste).length} سطر` : "بينفع لصق من إكسل كمان."}
                            </small>
                          </label>
                        )}
                      </>
                    )}

                    {error && <p className="crmError">{error}</p>}

                    <div className="crmModalRow">
                      <button className="crmBtn quiet" onClick={() => setMode(null)} type="button">
                        إلغاء
                      </button>
                      <button
                        className="crmBtn primary"
                        disabled={busy || !ready}
                        onClick={() => void preview()}
                        type="button"
                      >
                        {busy ? "عم نفحص…" : "التالي"}
                      </button>
                    </div>
                  </>
                )}

                {step === "review" && (
                  <>
                    <h3>مراجعة قبل الإضافة</h3>
                    <p className="crmModalWho">
                      {[
                        `${joining} بينضمّوا للمسار`,
                        touching ? `${touching} بتتعدّل بياناتهم بس` : "",
                        out ? `${out} برّا` : ""
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>

                    {rows.map((row) => {
                      const decision = decisions[row.index] ?? "use";
                      return (
                        <div className={`addRow${row.problem ? " bad" : ""}`} key={row.index}>
                          <div className="addWho">
                            <strong>{row.name || row.existing?.name || "بلا اسم"}</strong>
                            <span className="crmRowDetail">
                              {row.phone || row.raw}
                              {row.city ? ` · ${row.city}` : ""}
                            </span>
                          </div>

                          {row.problem ? (
                            <span className="crmPill alert">{row.problem}</span>
                          ) : !row.existing ? (
                            <span className="crmPill live">جديدة</span>
                          ) : (
                            <div className="addDup">
                              <span className="crmPill alert">
                                {row.existing.onPath ? "على المسار خلص" : "موجودة بالمنظومة"}
                                {row.existing.name && row.existing.name !== row.name
                                  ? ` · ${row.existing.name}`
                                  : ""}
                              </span>
                              <div className="addPicks">
                                {DECISIONS.map((option) => (
                                  <label
                                    className={`addPick${decision === option.key ? " on" : ""}`}
                                    key={option.key}
                                    title={option.note}
                                  >
                                    <input
                                      checked={decision === option.key}
                                      name={`decision-${row.index}`}
                                      onChange={() => setDecisions({ ...decisions, [row.index]: option.key })}
                                      type="radio"
                                    />
                                    {option.label}
                                  </label>
                                ))}
                              </div>
                              <small className="crmNote">
                                {DECISIONS.find((option) => option.key === decision)?.note}
                              </small>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {actions.length > 0 && joining > 0 && (
                      <>
                        <h4 className="addHead">شو بدنا نطبّق عليهم من اللي فات</h4>
                        {actions.map((action) => {
                          const on = picked.includes(action.key);
                          return (
                            <label className={`dlvCard${on ? " on" : ""}`} key={action.key}>
                              <input
                                checked={on}
                                onChange={(event) =>
                                  setPicked((current) =>
                                    event.target.checked
                                      ? [...current, action.key]
                                      : current.filter((key) => key !== action.key)
                                  )
                                }
                                type="checkbox"
                              />
                              <span>
                                <strong>{action.label}</strong>
                                <span className="crmRowDetail" style={{ display: "block" }}>
                                  {action.note}
                                </span>
                              </span>
                            </label>
                          );
                        })}
                        {steps > 1 && (
                          <p className="crmNote">
                            🕐 {steps} رسائل — بتنفكّ وحدة كل دقيقة مش دفعة وحدة، عشان ميتا ما تقراها سبام.
                          </p>
                        )}
                      </>
                    )}

                    {/* الاسم العبري — نفس حقل «تحويل لمنتسب». بيروح
                        على القوائم وعلى شركات التوصيل، فمقترح وقابل
                        للتصحيح هون أرخص من تصحيحه بعد ما تطلع ورقة. */}
                    {single && joining + touching > 0 && (
                      <label className="addField">
                        <span>
                          بالعبري — مقترح آلياً، <strong>عدّله إذا غلط</strong>
                        </span>
                        <input dir="rtl" onChange={(event) => setHebrew(event.target.value)} value={hebrew} />
                      </label>
                    )}

                    {error && <p className="crmError">{error}</p>}

                    <div className="crmModalRow">
                      <button className="crmBtn quiet" onClick={() => setStep("input")} type="button">
                        رجوع
                      </button>
                      <button
                        className="crmBtn primary"
                        disabled={busy || joining + touching === 0}
                        onClick={() => (single ? setStep("pay") : void apply())}
                        type="button"
                      >
                        {single ? "التالي — الدفع" : busy ? "عم نضيف…" : joining > 0 ? `أضف ${joining}` : `حدّث ${touching}`}
                      </button>
                    </div>
                  </>
                )}

                {/* الدفع — نفس شاشة «تحويل لمنتسب» بالحرف. */}
                {step === "pay" && single && (
                  <>
                    <h3>الدفع</h3>
                    <div className="cnvAsk">
                      <span>دَفَع؟</span>
                      <button
                        className={paid === true ? "crmBtn primary" : "crmBtn"}
                        onClick={() => setPaid(true)}
                        type="button"
                      >
                        آه
                      </button>
                      <button
                        className={paid === false ? "crmBtn primary" : "crmBtn"}
                        onClick={() => {
                          setPaid(false);
                          setMethod(null);
                          setPaymentId(null);
                        }}
                        type="button"
                      >
                        لسّه
                      </button>
                    </div>

                    {paid === true && (
                      <>
                        <label className="addField">
                          <span>وسيلة الدفع</span>
                          <select
                            onChange={(event) => setMethod(Number(event.target.value) || null)}
                            value={method ?? ""}
                          >
                            <option value="">اختاري…</option>
                            {METHODS.map((item) => (
                              <option key={item.code} value={item.code}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        {/* احتمالات مش حكم — المطابقة بالاسم لحالها
                            عملت حسابات مكرّرة. الأدمن بيوثّق وحدة. */}
                        <div className="cnvMatch">
                          <span className="crmRowDetail">
                            {!single.maySeeIncome
                              ? "دفاتر مورنينج ما بتنعرض بصلاحيتك — سجّلي الوسيلة وبس، والربط بيعمله المالك."
                              : single.payments.length
                                ? "دفعات من مورنينج ممكن تكون إلها — وثّقي وحدة:"
                                : "ما لقينا دفعة بمورنينج على هاد الرقم ولا الاسم."}
                          </span>
                          {single.payments.map((item) => (
                            <button
                              className={paymentId === item.id ? "cnvPay on" : "cnvPay"}
                              key={item.id}
                              onClick={() => setPaymentId(paymentId === item.id ? null : item.id)}
                              type="button"
                            >
                              <span className="cnvPayTop">
                                <strong>{Math.round(item.amount)} ش.ج</strong>
                                <span className="crmLtr">{item.paidOn}</span>
                                <span className={item.matchedBy === "phone" ? "crmPill live" : "crmPill"}>
                                  {item.matchedBy === "phone" ? "بالرقم" : "بالاسم"}
                                </span>
                              </span>
                              <span className="crmRowDetail">
                                {item.clientName} · <span className="crmLtr">{item.clientPhone}</span>
                                {item.takenBy ? ` · ⚠️ مربوطة بـ${item.takenBy.name}` : ""}
                              </span>
                            </button>
                          ))}
                        </div>
                      </>
                    )}

                    {error && <p className="crmError">{error}</p>}

                    <div className="crmModalRow">
                      <button className="crmBtn quiet" onClick={() => setStep("review")} type="button">
                        رجوع
                      </button>
                      {/* المسار السريع محفوظ: اللي بدّه يضمّ وبس ما
                          بينحبس بشاشة دفع ما إلها جواب عنده. */}
                      <button className="crmBtn quiet" disabled={busy} onClick={() => void apply()} type="button">
                        {busy ? "عم نضيف…" : "ضمّه وبس"}
                      </button>
                      <button
                        className="crmBtn primary"
                        disabled={paid === null}
                        onClick={() => setStep("product")}
                        type="button"
                      >
                        التالي — المنتَج
                      </button>
                    </div>
                  </>
                )}

                {/* المنتَج — بينحفظ كملصق، والمرحلة بتصير «منتسب». */}
                {step === "product" && single && (
                  <>
                    <h3>المنتَج</h3>
                    <p className="crmRowDetail" style={{ marginTop: 0 }}>
                      بينحفظ كملصق على المحادثة وبيخلّيه منتسب. بتقدري تختاري أكثر من واحد.
                    </p>
                    <div className="cnvProducts">
                      {single.products.map((product) => {
                        const on = products.includes(product.key);
                        return (
                          <button
                            className={on ? "cnvProduct on" : "cnvProduct"}
                            key={product.key}
                            onClick={() =>
                              setProducts((current) =>
                                on ? current.filter((item) => item !== product.key) : [...current, product.key]
                              )
                            }
                            type="button"
                          >
                            <span className="cnvProductName">{product.label}</span>
                            <span className="cnvProductKind">{product.kind === "path" ? "مسار" : "إضافة"}</span>
                            <span className="cnvProductDetail">
                              {product.detail}
                              {marksHint(product) ? (
                                <>
                                  <br />
                                  <strong>{marksHint(product)}</strong>
                                </>
                              ) : null}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {error && <p className="crmError">{error}</p>}

                    <div className="crmModalRow">
                      <button className="crmBtn quiet" onClick={() => setStep("pay")} type="button">
                        رجوع
                      </button>
                      <button className="crmBtn primary" disabled={busy} onClick={() => void apply()} type="button">
                        {busy ? "عم نضيف…" : products.length ? "أضف وحوّله لمنتسب" : "أضف بلا منتَج"}
                      </button>
                    </div>
                  </>
                )}

                {step === "done" && outcome && (
                  <>
                    <h3>انضافوا</h3>
                    <ul className="crmModalList">
                      <li>{outcome.added} انضمّوا للمسار</li>
                      {outcome.updated > 0 && <li>{outcome.updated} انتحدّثت بياناتهم</li>}
                      {outcome.skipped > 0 && <li>{outcome.skipped} انتجاهلوا</li>}
                      {outcome.queued > 0 && <li>{outcome.queued} رسالة تعويض بالطابور</li>}
                      {/* الصف بينفتح فاضي: اللي بنعرفه بينكتب والباقي بيستنى. */}
                      {outcome.registered ? (
                        <li>
                          {outcome.registered} انفتحلهم صفّ بتقرير الاستمارات — بالاسم والتلفون والبلد،
                          والباقي فاضي لحد ما ينعرف
                        </li>
                      ) : null}
                      {outcome.converted && (
                        <li>
                          صار منتسب ·{" "}
                          {outcome.converted.labels
                            .map((key) => single?.products.find((item) => item.key === key)?.label ?? key)
                            .join(" + ")}
                          {outcome.converted.linkedPayment ? " · وانربطت دفعة من مورنينج" : ""}
                        </li>
                      )}
                      {/* بينقال لأنّ التعليم بيصير بشاشة تانية — بلاه ما حدا بيعرف إنّه صار. */}
                      {outcome.converted?.marked?.length ? (
                        <li>انعلّم «نعم» بتقرير الاستمارات · {outcome.converted.marked.join(" + ")}</li>
                      ) : null}
                      {outcome.convertError && <li>⚠️ انضمّ بس ما انحوّل لمنتسب: {outcome.convertError}</li>}
                      {outcome.problems.map((problem, index) => (
                        <li key={index}>
                          ⚠️ {problem.name || problem.phone}: {problem.error}
                        </li>
                      ))}
                    </ul>
                    <div className="crmModalRow">
                      <button className="crmBtn primary" onClick={() => setMode(null)} type="button">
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
