"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AppProgram } from "@/app/lib/afkar-app/person";
import { foodPayload, mealSharedBy, nutritionError, parseAmount, type AppFood, type AppProgramFull, type AppTemplate, type AppTemplateRow, type FoodForm, type Goals, type ProgramForm, type SlotForm, type SlotType, type Values } from "@/app/lib/afkar-app/nutrition";
import { mealTotals, rowValues, runningKcal, sumValues, weighInEvery } from "@/app/lib/afkar-app/meal-math";
import { FoodPicker } from "../FoodPicker";
import { MacroSummary } from "../MacroSummary";
import { MealTable, type MealRow } from "../MealTable";

const BLANK: ProgramForm = { key: "", name: "", length_days: "90", weigh_in_every: "7", teen_mode: false, goals: { kcal: "", protein: "", carb: "", fat: "" }, days: [{ meal_template_ids: [], content: "" }] };
const dash = (v: number | undefined) => (v === undefined ? "—" : v);

/** A menu is one day: its meals repeat for the whole subscription. An older program with days opens on its first. */
function toForm(p: AppProgramFull): ProgramForm {
  const every = weighInEvery(p.weigh_in_days, p.length_days);
  const first = p.days[0];
  return {
    key: p.key, name: p.name.ar, name_text: p.name, length_days: String(p.length_days), teen_mode: p.teen_mode,
    // Days that aren't an even spacing are kept as they were until Afkar types «every X».
    ...(every !== null ? { weigh_in_every: String(every) } : p.weigh_in_days.length === 0 ? { weigh_in_every: "" } : { weigh_in: p.weigh_in_days.map((d) => d + 1).join(", ") }),
    goals: { kcal: String(p.goals?.kcal ?? ""), protein: String(p.goals?.protein ?? ""), carb: String(p.goals?.carb ?? ""), fat: String(p.goals?.fat ?? "") },
    days: [{ meal_template_ids: first?.meal_template_ids ?? [], content: first?.content?.ar ?? "", content_text: first?.content ?? null }]
  };
}

type Detail = { template: AppTemplate; foods: Map<string, AppFood> };

export function ProgramEditor({ programs, templates, canEdit }: { programs: AppProgram[]; templates: AppTemplateRow[]; canEdit: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<ProgramForm>(BLANK);
  const [hadDays, setHadDays] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [openMeals, setOpenMeals] = useState<Set<number>>(new Set());
  const [details, setDetails] = useState<Map<string, Detail | "error">>(new Map());
  /**
   * الوجبات اللي انتعدّلت من جوّا التفريط — المفتاح معرّف الوجبة.
   *
   * 🔑 **التعديل بيضل محلي لحد الحفظ.** وهي عم «تلعب شوي» بتنزل كالوري
   * وبتطلّع، لازم المجموع و«ضلّ كم» يتحرّكوا معها على طول — بس ولا كتابة
   * بتروح على الوجبة قبل ما تكبس حفظ.
   */
  const [drafts, setDrafts] = useState<Map<string, SlotForm[]>>(new Map());
  /** للوجبة المشتركة: «نسخة لهاد التفريط» ولا «عدّليها لكل التفريطات». */
  const [shareChoice, setShareChoice] = useState<Map<string, "copy" | "all">>(new Map());
  const [adding, setAdding] = useState<string | null>(null);
  /**
   * تعديل **قيم الصنف نفسه** (لكل 100 غ) من جوّا التفريط.
   *
   * وسام: «يكون عندها حرية التصرف… تعمل إيديت للقيم الغذائية بقلب
   * الوجبات أو الأطعمة». بس هاد مش متل تعديل كمية:
   *
   * 🔴 **الصنف مشترك بطبعه.** قيمه ما بتنتسخ لا بالوجبة ولا بخطة
   * المنتسبة — خطة المنتسبة بتحفظ `food_id` و`qty` وبس، وأرقام يومها
   * بتنحسب من الصنف وقت العرض. يعني تغيير «سعرات اللبنة» بيغيّر **كل
   * وجبة وكل تفريط وكل منتسبة شغّالة** بنفس اللحظة. ولهيك بينسأل
   * بخطوتين، وما في افتراضي بيعدّي بالكبسة الأولى.
   */
  const [foodEdit, setFoodEdit] = useState<
    { mealId: string; food: AppFood; kcal: string; protein: string; carb: string; fat: string; step: "edit" | "confirm"; busy: boolean; error: string } | null
  >(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [badField, setBadField] = useState<"key" | "name" | null>(null);
  const editor = useRef<HTMLElement>(null);
  const keyField = useRef<HTMLInputElement>(null);
  const nameField = useRef<HTMLInputElement>(null);

  // The editor opens under the list: a long list would hide that anything happened.
  useEffect(() => { if (editing) editor.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [editing]);

  const byId = useMemo(() => new Map(templates.map((t) => [t.id, t])), [templates]);
  const ids = form.days[0]?.meal_template_ids ?? [];
  const clearBad = () => { if (badField) setBadField(null); };
  const setIds = (next: string[]) => {
    setForm((f) => ({ ...f, days: [{ ...f.days[0]!, meal_template_ids: next }] }));
    setOpenMeals(new Set());
    setMessage(null);
  };
  const results = useMemo(() => {
    const query = q.trim();
    return query ? templates.filter((t) => t.name.ar.includes(query)).slice(0, 8) : [];
  }, [q, templates]);

  /** A day's kcal from the meals' totals; unknown when the app hasn't sent totals. */
  const dayKcal = (mealIds: string[] | undefined) => {
    if (!mealIds) return undefined;
    const list = mealIds.map((id) => byId.get(id)?.totals);
    return list.every(Boolean) ? sumValues(list).kcal : undefined;
  };

  function start(next: ProgramForm, id: string | "new", days: number) {
    setForm(next);
    // مسودّات تفريط سابق ما إلها شغل بهاد — وبتنحفظ عليه لو ضلّت.
    setDrafts(new Map());
    setShareChoice(new Map());
    setAdding(null);
    setFoodEdit(null);
    setHadDays(days);
    setConfirmed(false);
    setOpenMeals(new Set());
    setQ("");
    setEditing(id);
  }

  async function open(id: string, copy = false) {
    setMessage(null);
    const response = await fetch(`/api/app-programs/${id}`, { cache: "no-store" }).catch(() => null);
    const body = response?.ok ? ((await response.json().catch(() => null)) as AppProgramFull | null) : null;
    if (!body) return setMessage({ ok: false, text: nutritionError("UNREACHABLE") });
    const next = toForm(body);
    start(copy ? { ...next, key: `${next.key}-2`.slice(0, 40), name: `${next.name} (نسخة)`, name_text: { ar: `${next.name} (نسخة)` } } : next, copy ? "new" : id, body.days.length);
  }

  async function toggle(i: number, id: string) {
    const next = new Set(openMeals);
    if (next.has(i)) next.delete(i); else next.add(i);
    setOpenMeals(next);
    if (!next.has(i) || details.has(id)) return;
    const response = await fetch(`/api/app-templates/${id}`, { cache: "no-store" }).catch(() => null);
    const body = response?.ok ? ((await response.json().catch(() => null)) as { template: AppTemplate; foods: AppFood[] } | null) : null;
    setDetails((all) => new Map(all).set(id, body ? { template: body.template, foods: new Map(body.foods.map((f) => [f.id, f])) } : "error"));
  }

  /**
   * الناقص قبل ما نبعت — ومعه وين يروح المؤشر.
   *
   * 🔴 **«الرمز بالإنجليزية» إجباري وما كان يبيّن هيك.** الخادم بيرفض
   * بـ`KEY`، والرسالة كانت بتنزل **تحت أزرار الحفظ** بخط رمادي باهت
   * بينما الحقل فوق برّا الشاشة — فالشكل اللي بيوصل «كبست حفظ وما صار
   * إشي». صار فعلياً عند أفكار 25.12: أربع محاولات، كلهن 400، وولا
   * وحدة انحفظت.
   *
   * فالفحص هون: بنمسك الناقص قبل الشبكة، بنكتبه **فوق الزر** بصندوق
   * واضح، وبنوخد المؤشر عالحقل نفسه.
   */
  function missing(): { text: string; field?: "key" | "name" } | null {
    if (!form.name.trim()) return { text: "اكتبي اسم التفريط.", field: "name" };
    if (!/^[a-z0-9-]{2,40}$/.test(form.key.trim())) {
      return { text: "ناقص «الرمز بالإنجليزية» — إجباري، وبحروف إنجليزية صغيرة وأرقام وشرطات بس، مثل clean-week.", field: "key" };
    }
    if (ids.length === 0) return { text: "أضيفي وجبة واحدة على الأقل للتفريط." };
    return null;
  }

  /**
   * حفظ الوجبات المعدّلة أولاً، وبعدين التفريط بالمعرّفات اللي طلعت.
   *
   * 🔑 **الوجبة المشتركة ما بتنعدّل بالصمت.** نفس الوجبة ممكن تكون بتفريط
   * تاني، وتعديلها هناك بيصير بلا ما حدا يطلبه. فلو كانت مشتركة بينسأل:
   * نسخة لهاد التفريط (الافتراضي) ولا تعديل للكل. وإذا هي مستعملة هون وبس،
   * بتنعدّل بمحلّها وما في سؤال من ولا إشي.
   *
   * ⚠️ **والترتيب مقصود:** لو وقع الحفظ بنص الطريق، اللي انحفظ وجبات —
   * والتفريط بعده بيتصلّح بإعادة الكبس. العكس (تفريط بيشاور على نسخة ما
   * انخلقت) بيكسر التفريط نفسه.
   */
  async function save() {
    const gap = missing();
    if (gap) {
      setMessage({ ok: false, text: gap.text });
      setBadField(gap.field ?? null);
      const field = gap.field === "key" ? keyField.current : gap.field === "name" ? nameField.current : null;
      (field ?? editor.current)?.scrollIntoView({ behavior: "smooth", block: field ? "center" : "start" });
      field?.focus();
      return;
    }
    setBusy(true);
    setBadField(null);
    setMessage(null);
    let mealIds = [...ids];
    for (const [id, slots] of drafts) {
      if (!ids.includes(id)) continue; // وجبة انشالت من التفريط بعد ما انتعدّلت
      const d = details.get(id);
      if (!d || d === "error") continue;
      const copy = sharing(id).shared && (shareChoice.get(id) ?? "copy") === "copy";
      const name = copy ? `${d.template.name.ar} — ${form.name.trim() || form.key || "تفريط"}`.slice(0, 200) : d.template.name.ar;
      const payload = {
        name, name_text: copy ? { ar: name } : d.template.name,
        time: d.template.default_time ?? "", note: d.template.note?.ar ?? "", note_text: d.template.note, slots
      };
      const response = await fetch(copy ? "/api/app-templates" : `/api/app-templates/${id}`, {
        method: copy ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
      }).catch(() => null);
      const saved = response ? await response.json().catch(() => ({})) : {};
      if (!response?.ok) {
        setBusy(false);
        return setMessage({ ok: false, text: `${d.template.name.ar}: ${nutritionError(saved.error ?? "UNREACHABLE")}${typeof saved.row === "number" ? ` (الصنف ${saved.row + 1})` : ""}` });
      }
      if (copy) {
        if (!saved.id) {
          setBusy(false);
          return setMessage({ ok: false, text: `${d.template.name.ar}: النسخة انحفظت بلا معرّف — جرّبي كمان مرة.` });
        }
        mealIds = mealIds.map((x) => (x === id ? (saved.id as string) : x));
      }
    }

    const sending = { ...form, days: [{ ...form.days[0]!, meal_template_ids: mealIds }] };
    const response = await fetch(editing === "new" ? "/api/app-programs" : `/api/app-programs/${editing}`, {
      method: editing === "new" ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sending)
    }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    setBusy(false);
    if (!response?.ok) return setMessage({ ok: false, text: body.error === "DAY" ? "أضيفي وجبة واحدة على الأقل." : nutritionError(body.error ?? "UNREACHABLE") });
    setMessage({ ok: true, text: drafts.size ? `حُفظ التفريط، ومعه ${drafts.size === 1 ? "وجبة معدّلة" : `${drafts.size} وجبات معدّلة`}.` : "حُفظ التفريط." });
    setEditing(null);
    setForm(BLANK);
    setDrafts(new Map());
    setShareChoice(new Map());
    router.refresh();
  }

  /** الوجبة كما هي بالمكتبة، بصيغة قابلة للتعديل. البديل بلا كمية بيضل «تلقائي». */
  const toSlotForms = (d: Detail): SlotForm[] => d.template.slots.map((s) => ({
    slot_type: s.slot_type, food_id: s.food_id, portion_id: s.portion_id, qty: String(s.qty),
    alternatives: s.alternatives.map((a) => ({ food_id: a.food_id, portion_id: a.portion_id, qty: a.qty_manual ? String(a.qty) : "" }))
  }));

  const slotsOf = (id: string): SlotForm[] | null => {
    const draft = drafts.get(id);
    if (draft) return draft;
    const d = details.get(id);
    return d && d !== "error" ? toSlotForms(d) : null;
  };

  /** تعديل وجبة: أول لمسة بتنسخ الأصل لمسودّة، وبعدها كل تعديل عليها. */
  function editMeal(id: string, next: (slots: SlotForm[]) => SlotForm[]) {
    const base = slotsOf(id);
    if (!base) return;
    setDrafts((all) => new Map(all).set(id, next(base)));
    setMessage(null);
  }

  /**
   * مجاميع الوجبة: من المسودّة إذا انتعدّلت، وإلا من المكتبة.
   *
   * 🔑 بلا هيك «ضلّ كم» بيضل على الأرقام القديمة وهي عم تعدّل — يعني
   * المؤشر بيكذب بالضبط باللحظة اللي بتحتاجه فيها.
   */
  const totalsOf = (id: string): Values | undefined => {
    const draft = drafts.get(id);
    const d = details.get(id);
    if (draft && d && d !== "error") return mealTotals(draft, d.foods);
    return byId.get(id)?.totals;
  };

  /**
   * مين كمان بيستعمل هاي الوجبة.
   *
   * 🔴 **وقائمة التفريطات بترجّع وجبات اليوم الأول وبس** (`firstDayMealTemplateIds`)
   * — فتفريط قديم بأيام ممكن يستعملها بيوم تالت وما نشوفها. لهيك وجود أي
   * تفريط بأيام معناه «ما منقدر نجزم»، والسؤال بينسأل بأي حال.
   */
  const sharing = (id: string) => mealSharedBy(programs, editing === "new" ? null : editing, id);

  const mealRows = (d: Detail): MealRow[] => d.template.slots.map((s, i) => {
    const food = d.foods.get(s.food_id);
    const portion = food?.portions.find((p) => p.id === s.portion_id);
    return {
      key: `r${i}`, name: food?.name.ar ?? "صنف غير موجود", qty: s.qty, portion: portion ? `${portion.label.ar} (${portion.grams} غ)` : "—",
      slotType: s.slot_type, values: rowValues(food, s.portion_id, s.qty),
      alternatives: s.alternatives.map((a, n) => {
        const af = d.foods.get(a.food_id);
        const ap = af?.portions.find((p) => p.id === a.portion_id);
        return { key: `r${i}a${n}`, name: af?.name.ar ?? "صنف غير موجود", qty: a.qty_manual ? a.qty : <>{a.qty} <span className="auto">تلقائي</span></>, portion: ap ? `${ap.label.ar} (${ap.grams} غ)` : "—", values: rowValues(af, a.portion_id, a.qty) };
      })
    };
  });

  /** نفس جدول الوجبة، بس الكمية والحصة حقول — التعديل بمحلّه بلا ما تطلع من التفريط. */
  const editRows = (id: string, d: Detail, slots: SlotForm[]): MealRow[] => slots.map((slot, i) => {
    const food = d.foods.get(slot.food_id);
    const set = (patch: Partial<SlotForm>) => editMeal(id, (all) => all.map((x, n) => (n === i ? { ...x, ...patch } : x)));
    return {
      key: `e${i}`,
      name: food?.name.ar ?? "صنف غير موجود",
      qty: <input aria-label="الكمية" inputMode="decimal" onChange={(e) => set({ qty: e.target.value })} value={slot.qty} />,
      portion: food ? (
        <select aria-label="الحصة" onChange={(e) => set({ portion_id: e.target.value })} value={slot.portion_id}>
          {food.portions.map((p) => <option key={p.id} value={p.id}>{p.label.ar} ({p.grams} غ)</option>)}
        </select>
      ) : "—",
      slotType: slot.slot_type as SlotType,
      values: rowValues(food, slot.portion_id, slot.qty),
      actions: (
        <>
          {food && <button className="crmBtn quiet" onClick={() => setFoodEdit({ mealId: id, food, kcal: String(food.per100.kcal), protein: String(food.per100.protein), carb: String(food.per100.carb), fat: String(food.per100.fat), step: "edit", busy: false, error: "" })} type="button">القيم</button>}
          <button className="crmBtn quiet" onClick={() => editMeal(id, (all) => all.filter((_, n) => n !== i))} type="button">حذف</button>
        </>
      ),
      alternatives: slot.alternatives.map((a, n) => {
        const af = d.foods.get(a.food_id);
        const ap = af?.portions.find((p) => p.id === a.portion_id);
        // البدائل بتتعدّل من «الوجبات» — هون بتنعرض عشان ما تنتنسى إنها موجودة.
        return { key: `e${i}a${n}`, name: af?.name.ar ?? "صنف غير موجود", qty: a.qty === "" ? "" : a.qty, auto: a.qty === "", portion: ap ? `${ap.label.ar} (${ap.grams} غ)` : "—", values: a.qty === "" ? null : rowValues(af, a.portion_id, a.qty) };
      })
    };
  });

  /**
   * كتابة قيم الصنف — بعد ما تتأكّد بالخطوة التانية.
   *
   * ⚠️ بنعيد قراءة الصنف من الرد وبنحطّه بكل وجبة محمّلة، وبعدها
   * `router.refresh()` لمجاميع الوجبات المطوية (جايّة من الخادم) —
   * وإلا الرقم المفتوح بيتغيّر والمطوي بيضل كاذب.
   */
  async function applyFoodValues() {
    const edit = foodEdit;
    if (!edit) return;
    const f = edit.food;
    const payload: FoodForm = {
      ar: f.name.ar, he: f.name.he ?? "", en: f.name.en ?? "",
      synonyms: f.synonyms.join("، "), category: f.category ?? "",
      kcal: edit.kcal, protein: edit.protein, carb: edit.carb, fat: edit.fat,
      portions: f.portions.map((p) => ({ id: p.id, label: p.label.ar, grams: String(p.grams), text: p.label }))
    };
    const checked = foodPayload(payload);
    if (!checked.ok) return setFoodEdit({ ...edit, step: "edit", error: nutritionError(checked.error) });
    setFoodEdit({ ...edit, busy: true, error: "" });
    const response = await fetch(`/api/app-foods/${f.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as AppFood | { error?: string } | null;
    if (!response?.ok || !body || !("id" in body)) {
      return setFoodEdit({ ...edit, step: "edit", busy: false, error: nutritionError(body && "error" in body ? body.error : undefined) });
    }
    setDetails((all) => {
      const next = new Map(all);
      for (const [id, d] of next) {
        if (d === "error" || !d.foods.has(body.id)) continue;
        const foods = new Map(d.foods);
        foods.set(body.id, body);
        next.set(id, { template: d.template, foods });
      }
      return next;
    });
    setFoodEdit(null);
    setMessage({ ok: true, text: `انبدّلت قيم «${body.name.ar}» بكل وجبة وتفريط بيستعملها.` });
    router.refresh();
  }

  const known = ids.map((id) => totalsOf(id));
  const dayTotal = known.every(Boolean) ? sumValues(known) : null;
  /**
   * المجموع **بعد كل وجبة** بالترتيب — «قد إيش وصلنا» وهي عم تبني.
   *
   * 🔑 وسام: «نساعدها بالمؤشر لما عم تبني وجبات قد إيش وصلت كل مرة».
   * المجموع الكلي فوق بيقول الآخر؛ هاد بيقول **كل خطوة**، فبتعرف أي وجبة
   * أكلت المجال قبل ما تخلّص وترجع تفتّش.
   *
   * وأول وجبة مجهولة المجاميع بتقطع العدّ: مجموع بينحسب وفيها ناقص بيكذب.
   */
  const running = runningKcal(known);
  const goals: Goals = {};
  for (const k of ["kcal", "protein", "carb", "fat"] as const) {
    const n = parseAmount(form.goals[k]);
    if (n !== null && n > 0) goals[k] = n;
  }
  const legacyWeighIn = form.weigh_in_every === undefined && form.weigh_in;
  /** وجبات انتعدّلت وهي مستعملة بغير هاد التفريط — هاي اللي بدها قرار قبل الحفظ. */
  const dirtyShared = [...drafts.keys()]
    .filter((id) => ids.includes(id))
    .map((id) => ({ id, name: byId.get(id)?.name.ar ?? "وجبة", ...sharing(id) }))
    .filter((m) => m.shared);

  return (
    <>
      <section className="crmCard" data-tone="sage">
        <header>
          <span className="crmDot" /><h2>التفريط</h2><span className="crmPill tone spacer">{programs.length}</span>
          {canEdit && <button className="crmBtn primary" onClick={() => { setMessage(null); start(BLANK, "new", 1); }} type="button">+ تفريط جديد</button>}
        </header>
        {programs.length === 0 ? <p className="crmEmpty">لا تفريط بعد.</p> : programs.map((p) => (
          <div className="crmRow" key={p.id}>
            <span className="grow">
              <span className="crmRowTitle" style={{ display: "block" }}>{p.name}{(p.cycle_days ?? 1) > 1 && <span className="crmPill" style={{ marginInlineStart: 8 }}>بأيام</span>}</span>
              <span className="crmRowDetail" style={{ display: "block" }}>
                وجبات: {dash(p.meal_template_ids?.length)} · سعرات اليوم: {dash(dayKcal(p.meal_template_ids))}
              </span>
            </span>
            {canEdit && <button className="crmBtn quiet" onClick={() => void open(p.id, true)} type="button">نسخ كتفريط جديد</button>}
            <button className="crmBtn quiet" onClick={() => void open(p.id)} type="button">{canEdit ? "تعديل" : "عرض"}</button>
          </div>
        ))}
        {message && !editing && <p className={message.ok ? "crmRowDetail crmPad" : "crmEmpty"} role="status">{message.text}</p>}
      </section>

      {editing && (
        <section className="crmCard" data-tone="forest" ref={editor} style={{ scrollMarginTop: 60 }}>
          <header><span className="crmDot" /><h2>{editing === "new" ? "تفريط جديد" : form.name}</h2></header>
          <div className="crmPad" style={{ display: "grid", gap: 12 }}>
            {/* 🔴 **التحذير فوق، قبل الحقول.** المؤشر لحاله ما بيكفي: الشاشة
                بتنطّ وحقل بينوّر، وهي بتشوف إشي صار وما بتعرف شو بدّه منها.
                فالسطر الأول بيقول **شو الناقص بالاسم** قبل ما تدوّر. */}
            {message && !message.ok && (
              <div className="crmError" role="alert">
                {badField
                  ? <><strong>ما انحفظ — حقل إجباري فاضي:</strong> «{badField === "key" ? "رمز بالإنجليزية" : "اسم التفريط"}» (محدَّد بالأحمر تحت). عبّيه وكبسي «احفظي التفريط» من جديد.</>
                  : <><strong>ما انحفظ.</strong> {message.text}</>}
              </div>
            )}
            {editing !== "new" && <p className="crmRowDetail">التعديل يصل لمن تُسجَّل من الآن. من على التفريط تحتفظ بخطتها.</p>}
            {hadDays > 1 && (
              <div className="crmCard" data-tone="clay" style={{ padding: 12, display: "grid", gap: 8 }}>
                <strong>هاد مسار بأيام ({hadDays}) — المحرّر بيعرض اليوم الأول؛ الحفظ بيحوّله لتفريط بيوم واحد.</strong>
                {canEdit && (
                  <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <input checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} style={{ width: 20, height: 20, flex: "none" }} type="checkbox" />
                    <span>فهمت — احفظيه كتفريط بيوم واحد</span>
                  </label>
                )}
              </div>
            )}
            {templates.length === 0 && <p className="crmEmpty">لا وجبات بعد — ابدئي من «الوجبات».</p>}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <label className="crmField" style={{ flex: 2, minWidth: 180 }}><span>اسم التفريط</span><input disabled={!canEdit} maxLength={200} onChange={(e) => { clearBad(); setForm({ ...form, name: e.target.value }); }} ref={nameField} style={badField === "name" ? { borderColor: "var(--clay)" } : undefined} value={form.name} />
                {badField === "name" && <span className="crmRowDetail" style={{ color: "var(--clay)" }}>اكتبي الاسم.</span>}
              </label>
              <label className="crmField" style={{ flex: 1, minWidth: 150 }}>
                <span>رمز بالإنجليزية — إجباري ولا يتغيّر</span>
                <input dir="ltr" disabled={!canEdit || editing !== "new"} maxLength={40} onChange={(e) => { clearBad(); setForm({ ...form, key: e.target.value }); }} placeholder="extra-1500" ref={keyField} style={badField === "key" ? { borderColor: "var(--clay)" } : undefined} value={form.key} />
                {editing === "new" && <span className="crmRowDetail" style={badField === "key" ? { color: "var(--clay)" } : undefined}>حروف إنجليزية صغيرة وأرقام وشرطات — بلاه ما بينحفظ.</span>}
              </label>
              <label className="crmField" style={{ width: 120 }}><span>المدة بالأيام</span><input disabled={!canEdit} inputMode="numeric" onChange={(e) => setForm({ ...form, length_days: e.target.value })} value={form.length_days} /></label>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input checked={form.teen_mode} disabled={!canEdit} onChange={(e) => setForm({ ...form, teen_mode: e.target.checked })} style={{ width: 20, height: 20, flex: "none" }} type="checkbox" />
              <span>تفريط مراهقات: بلا أرقام وبلا أهداف وبلا وزن وقياسات عندها</span>
            </label>
            {!form.teen_mode && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
                {([["kcal", "هدف سعرات"], ["protein", "بروتين (غ)"], ["carb", "نشويات (غ)"], ["fat", "دهون (غ)"]] as const).map(([key, label]) => (
                  <label className="crmField" key={key} style={{ width: 110 }}><span>{label}</span><input disabled={!canEdit} inputMode="numeric" onChange={(e) => setForm({ ...form, goals: { ...form.goals, [key]: e.target.value } })} value={form.goals[key]} /></label>
                ))}
                <label className="crmField" style={{ width: 150 }}><span>يوم الوزن كل … أيام</span><input disabled={!canEdit} inputMode="numeric" onChange={(e) => {
                  // Clearing the field on a program with custom days goes back to those days, not to none.
                  const v = e.target.value;
                  setForm({ ...form, weigh_in_every: v.trim() === "" && form.weigh_in ? undefined : v });
                }} placeholder="مثلاً 7" value={form.weigh_in_every ?? ""} /></label>
              </div>
            )}
            {!form.teen_mode && legacyWeighIn && <p className="crmRowDetail">أيام وزن مخصّصة: <bdi dir="ltr">{form.weigh_in}</bdi> — اكتبي «كل X» لتبديلها.</p>}
            <label className="crmField"><span>رسالة ثابتة للمنتسبة (اختياري)</span><input disabled={!canEdit} maxLength={200} onChange={(e) => setForm({ ...form, days: [{ ...form.days[0]!, content: e.target.value }] })} value={form.days[0]?.content ?? ""} /></label>

            {/* 🔑 **المجموع فوق الوجبات مش تحتها.** هي بتبني من فوق لتحت،
                فالرقم اللي بيقرّر «بدي أزيد ولا أنقّص» لازم يكون بوجهها وهي
                بتضيف — مش تحت آخر وجبة لتوصله بعد ما تخلص.
                (ثبّتناه بـ`sticky`؟ لأ — `.crmCard` عليها `overflow: hidden`
                فالتثبيت بينمسك جوّا الكرت وما بيعمل إشي؛ وبدالها كل وجبة
                بتحمل «بعدها كم صار».) */}
            {dayTotal ? <MacroSummary goals={form.teen_mode ? null : goals} title="مجموع اليوم" totals={dayTotal} /> : <p className="crmRowDetail">مجموع اليوم غير متوفّر الآن.</p>}

            <strong>الوجبات</strong>
            {ids.length === 0 && <p className="crmEmpty">لا وجبات بالتفريط بعد.</p>}
            {ids.map((id, i) => {
              const t = byId.get(id);
              const isOpen = openMeals.has(i);
              const d = details.get(id);
              const live = totalsOf(id);
              const edited = drafts.has(id);
              const slots = d && d !== "error" ? slotsOf(id) : null;
              return (
                <div key={`${id}-${i}`} style={{ display: "grid", gap: 8, padding: 10, border: "1.5px solid var(--line)", borderRadius: 14 }}>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <button aria-expanded={isOpen} className="crmBtn quiet" onClick={() => void toggle(i, id)} type="button">{isOpen ? "▾" : "▸"}</button>
                    <strong style={{ flex: 1, minWidth: 140 }}>
                      {t?.name.ar ?? "وجبة غير موجودة"}{t?.default_time && <span className="crmRowDetail"> · <bdi dir="ltr">{t.default_time}</bdi></span>}
                      {edited && <span className="crmPill" style={{ marginInlineStart: 8 }}>معدّلة — بتنحفظ مع التفريط</span>}
                    </strong>
                    <span className="crmRowDetail">
                      سعرات {dash(live?.kcal)} · بروتين {dash(live?.protein)} · نشويات {dash(live?.carb)} · دهون {dash(live?.fat)}
                      {running[i] !== null && !form.teen_mode && (
                        <>
                          {" · "}
                          <strong>
                            بعدها <bdi dir="ltr">{running[i]}</bdi>
                            {goals.kcal ? <> من <bdi dir="ltr">{goals.kcal}</bdi></> : null}
                          </strong>
                          {goals.kcal ? (
                            <span data-over={running[i]! > goals.kcal || undefined} className="crmMacroGap">
                              {" · "}
                              {running[i]! > goals.kcal
                                ? <>زيادة <bdi dir="ltr">{running[i]! - goals.kcal}</bdi></>
                                : <>ضلّ <bdi dir="ltr">{goals.kcal - running[i]!}</bdi></>}
                            </span>
                          ) : null}
                        </>
                      )}
                    </span>
                    {canEdit && (
                      <span style={{ display: "inline-flex", gap: 4 }}>
                        <button aria-label="لفوق" className="crmBtn quiet" disabled={i === 0} onClick={() => setIds(ids.map((x, n) => (n === i - 1 ? id : n === i ? ids[i - 1]! : x)))} type="button">↑</button>
                        <button aria-label="لتحت" className="crmBtn quiet" disabled={i === ids.length - 1} onClick={() => setIds(ids.map((x, n) => (n === i + 1 ? id : n === i ? ids[i + 1]! : x)))} type="button">↓</button>
                        <button className="crmBtn quiet" onClick={() => setIds(ids.filter((_, n) => n !== i))} type="button">إزالة</button>
                      </span>
                    )}
                    <Link className="crmBtn quiet" href="/new/app/templates">فتح الوجبة</Link>
                  </div>
                  {isOpen && (d === undefined ? <p className="crmRowDetail">لحظة…</p> : d === "error" ? <p className="crmEmpty">{nutritionError("UNREACHABLE")}</p> : (
                    <>
                      <MealTable rows={canEdit && slots ? editRows(id, d, slots) : mealRows(d)} empty="وجبة بلا أصناف." />
                      {foodEdit?.mealId === id && (
                        <div className="crmCard" data-tone="clay" style={{ padding: 12, display: "grid", gap: 10 }}>
                          <strong>قيم «{foodEdit.food.name.ar}» لكل 100 غ</strong>
                          {foodEdit.step === "edit" ? (
                            <>
                              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
                                <label className="crmField"><span>سعرات</span><input inputMode="decimal" onChange={(e) => setFoodEdit({ ...foodEdit, kcal: e.target.value })} value={foodEdit.kcal} /></label>
                                <label className="crmField"><span>بروتين (غ)</span><input inputMode="decimal" onChange={(e) => setFoodEdit({ ...foodEdit, protein: e.target.value })} value={foodEdit.protein} /></label>
                                <label className="crmField"><span>نشويات (غ)</span><input inputMode="decimal" onChange={(e) => setFoodEdit({ ...foodEdit, carb: e.target.value })} value={foodEdit.carb} /></label>
                                <label className="crmField"><span>دهون (غ)</span><input inputMode="decimal" onChange={(e) => setFoodEdit({ ...foodEdit, fat: e.target.value })} value={foodEdit.fat} /></label>
                              </div>
                              {foodEdit.error && <p className="crmError">{foodEdit.error}</p>}
                              <div className="crmModalRow">
                                <button className="crmBtn primary" onClick={() => setFoodEdit({ ...foodEdit, step: "confirm", error: "" })} type="button">كمّلي</button>
                                <button className="crmBtn quiet" onClick={() => setFoodEdit(null)} type="button">إلغاء</button>
                              </div>
                            </>
                          ) : (
                            <>
                              {/* 🔴 السؤال قبل الكتابة — مش بعدها. الصنف مش ملك هاد التفريط. */}
                              <p>
                                من {foodEdit.food.per100.kcal} سعرة · {foodEdit.food.per100.protein} بروتين · {foodEdit.food.per100.carb} نشويات · {foodEdit.food.per100.fat} دهون
                                {" ← "}
                                {foodEdit.kcal} سعرة · {foodEdit.protein} بروتين · {foodEdit.carb} نشويات · {foodEdit.fat} دهون
                              </p>
                              <p><strong>هاد بيغيّر الصنف نفسه</strong> — بكل وجبة وكل تفريط بيستعمله، <strong>وبخطط المنتسبات الشغّالة كمان</strong> (أرقام يومهن بتنحسب من الصنف، مش محفوظة عندهن). لو بدك تغيّري هاد التفريط وبس، بدّلي الكمية أو الحصة بالجدول فوق.</p>
                              {foodEdit.error && <p className="crmError">{foodEdit.error}</p>}
                              <div className="crmModalRow">
                                <button className="crmBtn primary" disabled={foodEdit.busy} onClick={() => void applyFoodValues()} type="button">{foodEdit.busy ? "لحظة…" : "آه، بدّلي الصنف للكل"}</button>
                                <button className="crmBtn quiet" disabled={foodEdit.busy} onClick={() => setFoodEdit({ ...foodEdit, step: "edit" })} type="button">رجوع</button>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                      {canEdit && (
                        adding === id ? (
                          <FoodPicker label={`صنف جديد لـ${t?.name.ar ?? "الوجبة"}`} onPick={(food) => {
                            // الصنف الجديد بينضاف للمسودّة وبينحفظ مع التفريط — زي أي تعديل هون.
                            d.foods.set(food.id, food);
                            editMeal(id, (all) => [...all, { slot_type: "protein", food_id: food.id, portion_id: food.portions[0]?.id ?? "", qty: "1", alternatives: [] }]);
                            setAdding(null);
                          }} />
                        ) : (
                          <button className="crmBtn quiet" onClick={() => setAdding(id)} style={{ justifySelf: "start" }} type="button">+ صنف</button>
                        )
                      )}
                      {canEdit && <p className="crmRowDetail">الكمية والحصة بتتعدّلوا هون · البدائل بتتعدّل من <Link href="/new/app/templates">الوجبات</Link>.</p>}
                    </>
                  ))}
                </div>
              );
            })}
            {canEdit && (
              <div style={{ display: "grid", gap: 4 }}>
                <label className="crmField"><span>أضيفي وجبة</span><input onChange={(e) => setQ(e.target.value)} placeholder="ابحثي باسم الوجبة" value={q} /></label>
                {results.map((t) => (
                  <button className="crmBtn quiet" key={t.id} onClick={() => { setIds([...ids, t.id]); setQ(""); }} style={{ justifyContent: "flex-start", textAlign: "right" }} type="button">
                    {t.name.ar} · سعرات: {dash(t.totals?.kcal)}
                  </button>
                ))}
                {q.trim() && results.length === 0 && <p className="crmRowDetail">لا نتائج.</p>}
              </div>
            )}
            {canEdit && dirtyShared.length > 0 && (
              <div className="crmCard" data-tone="clay" style={{ padding: 12, display: "grid", gap: 12 }}>
                <strong>وجبات عدّلتيها ومستعملة بغير هاد التفريط — شو منعمل فيهن؟</strong>
                {dirtyShared.map((m) => (
                  <div key={m.id} style={{ display: "grid", gap: 4 }}>
                    <span>
                      <strong>{m.name}</strong> — {m.others.length > 0 ? <>مستعملة كمان بـ<bdi>{m.others.join("، ")}</bdi></> : "ما منقدر نجزم: في تفريط بأيام والقائمة بتعرض وجبات اليوم الأول وبس"}
                    </span>
                    <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <input checked={(shareChoice.get(m.id) ?? "copy") === "copy"} name={`share-${m.id}`} onChange={() => setShareChoice((all) => new Map(all).set(m.id, "copy"))} type="radio" />
                      <span>نسخة لهاد التفريط بس — التفريطات التانية ما بتتغيّر</span>
                    </label>
                    <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <input checked={shareChoice.get(m.id) === "all"} name={`share-${m.id}`} onChange={() => setShareChoice((all) => new Map(all).set(m.id, "all"))} type="radio" />
                      <span>عدّلي الوجبة نفسها — بتتغيّر بكل تفريط بيستعملها</span>
                    </label>
                  </div>
                ))}
              </div>
            )}

            {/* الرسالة **فوق** الأزرار: تحتهن كانت آخر إشي بصفحة طويلة،
                وبخط رمادي باهت — فـ«ما انحفظ وما بعرف ليش». */}
            {message?.ok && <p className="crmRowDetail" role="status">{message.text}</p>}

            {canEdit && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="crmBtn primary" disabled={busy || (hadDays > 1 && !confirmed)} onClick={() => void save()} type="button">{busy ? "لحظة…" : "احفظي التفريط"}</button>
                <button className="crmBtn quiet" onClick={() => { setEditing(null); setMessage(null); setDrafts(new Map()); setShareChoice(new Map()); setAdding(null); }} type="button">إلغاء</button>
              </div>
            )}
            {!canEdit && <button className="crmBtn quiet" onClick={() => setEditing(null)} style={{ justifySelf: "start" }} type="button">إغلاق</button>}
          </div>
        </section>
      )}
    </>
  );
}
