"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { nutritionError, type AppFood, type Text, type AppTemplate, type AppTemplateRow, type SlotForm, type SlotType } from "@/app/lib/afkar-app/nutrition";
import { mealTotals, rowValues } from "@/app/lib/afkar-app/meal-math";
import { FoodPicker } from "../FoodPicker";
import { MacroSummary } from "../MacroSummary";
import { MealTable, SLOT_LABEL, type MealRow } from "../MealTable";

type Form = { name: string; time: string; note: string; name_text?: Text; note_text?: Text | null; slots: SlotForm[] };
const BLANK: Form = { name: "", time: "", note: "", slots: [] };
const dash = (v: number | undefined) => (v === undefined ? "—" : v);

/** A meal is its foods; each has alternatives under it. An alternative's amount left empty is counted by the app from the values. */
export function TemplateEditor({ templates, canEdit }: { templates: AppTemplateRow[]; canEdit: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<Form>(BLANK);
  const [foods, setFoods] = useState<Map<string, AppFood>>(new Map());
  const [picking, setPicking] = useState<{ row: number; kind: "alt" | "main" } | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const editor = useRef<HTMLElement>(null);

  // The editor opens under the list: a long list would hide that anything happened.
  useEffect(() => { if (editing) editor.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [editing]);

  const shown = useMemo(() => {
    const query = q.trim();
    return query ? templates.filter((t) => t.name.ar.includes(query)) : templates;
  }, [q, templates]);

  const remember = (food: AppFood) => setFoods((all) => new Map(all).set(food.id, food));
  const setSlot = (i: number, patch: Partial<SlotForm>) => {
    setForm((f) => ({ ...f, slots: f.slots.map((s, n) => (n === i ? { ...s, ...patch } : s)) }));
    setMessage(null);
  };

  /** Open a meal to edit, or (copy) as the start of a new one with the same foods. */
  async function open(id: string, copy = false) {
    setMessage(null);
    setPicking(null);
    const response = await fetch(`/api/app-templates/${id}`, { cache: "no-store" }).catch(() => null);
    const body = response?.ok ? ((await response.json().catch(() => null)) as { template: AppTemplate; foods: AppFood[] } | null) : null;
    if (!body) return setMessage({ ok: false, text: nutritionError("UNREACHABLE") });
    const t = body.template;
    setFoods(new Map(body.foods.map((f) => [f.id, f])));
    const name = copy ? `${t.name.ar} (نسخة)` : t.name.ar;
    setForm({
      // A copy keeps only the Arabic name: an old Hebrew name would sit under a new meal.
      name, name_text: copy ? { ar: name } : t.name, note_text: t.note, time: t.default_time ?? "", note: t.note?.ar ?? "",
      slots: t.slots.map((s) => ({
        slot_type: s.slot_type, food_id: s.food_id, portion_id: s.portion_id, qty: String(s.qty),
        // Only amounts typed by hand are kept as typed; the rest recount when the main food changes.
        alternatives: s.alternatives.map((a) => ({ food_id: a.food_id, portion_id: a.portion_id, qty: a.qty_manual ? String(a.qty) : "" }))
      }))
    });
    setEditing(copy ? "new" : id);
  }

  async function save() {
    setBusy(true);
    setMessage(null);
    const response = await fetch(editing === "new" ? "/api/app-templates" : `/api/app-templates/${editing}`, {
      method: editing === "new" ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form)
    }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    setBusy(false);
    if (!response?.ok) return setMessage({ ok: false, text: nutritionError(body.error ?? "UNREACHABLE") + (typeof body.row === "number" ? ` (الصنف ${body.row + 1})` : "") });
    setMessage({ ok: true, text: "حُفظت الوجبة." });
    setEditing(null);
    setForm(BLANK);
    router.refresh();
  }

  const portionSelect = (food: AppFood | undefined, value: string, onChange: (id: string) => void) => {
    if (!food) return "—";
    const current = food.portions.find((p) => p.id === value);
    if (!canEdit) return current ? `${current.label.ar} (${current.grams} غ)` : "—";
    return (
      <select onChange={(e) => onChange(e.target.value)} value={value}>
        {food.portions.map((p) => <option key={p.id} value={p.id}>{p.label.ar} ({p.grams} غ)</option>)}
      </select>
    );
  };
  const qtyInput = (value: string, onChange: (v: string) => void, placeholder?: string) =>
    canEdit ? <input aria-label="الكمية" inputMode="decimal" onChange={(e) => onChange(e.target.value)} placeholder={placeholder} value={value} /> : value;

  const rows: MealRow[] = form.slots.map((slot, i) => {
    const main = foods.get(slot.food_id);
    return {
      key: `s${i}`,
      name: main?.name.ar ?? "صنف غير موجود",
      qty: qtyInput(slot.qty, (qty) => setSlot(i, { qty })),
      portion: portionSelect(main, slot.portion_id, (portion_id) => setSlot(i, { portion_id })),
      slotType: slot.slot_type as SlotType,
      slot: canEdit ? (
        <select aria-label="الفئة" onChange={(e) => setSlot(i, { slot_type: e.target.value })} value={slot.slot_type}>
          {Object.entries(SLOT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      ) : undefined,
      values: rowValues(main, slot.portion_id, slot.qty),
      actions: canEdit && (
        <span style={{ display: "inline-flex", gap: 4 }}>
          <button className="crmBtn quiet" onClick={() => setPicking(picking?.row === i && picking.kind === "main" ? null : { row: i, kind: "main" })} type="button">تغيير</button>
          <button className="crmBtn quiet" onClick={() => setPicking(picking?.row === i && picking.kind === "alt" ? null : { row: i, kind: "alt" })} type="button">+ بديل</button>
          <button className="crmBtn quiet" onClick={() => { setPicking(null); setForm({ ...form, slots: form.slots.filter((_, n) => n !== i) }); }} type="button">حذف</button>
        </span>
      ),
      below: picking?.row === i && picking.kind === "main" ? (
        // The alternatives stay: amounts left empty recount from the new main food when the app saves.
        <FoodPicker label={`صنف بدل ${main?.name.ar ?? "الصنف"}`} onPick={(food) => {
          remember(food);
          setSlot(i, { food_id: food.id, portion_id: food.portions[0]?.id ?? "" });
          setPicking(null);
        }} />
      ) : picking?.row === i ? (
        <FoodPicker label={`بديل لـ${main?.name.ar ?? "الصنف"} — اتركي الكمية فارغة لتُحسب من القيم`} onPick={(food) => {
          remember(food);
          setSlot(i, { alternatives: [...slot.alternatives, { food_id: food.id, portion_id: food.portions[0]?.id ?? "", qty: "" }] });
          setPicking(null);
        }} />
      ) : undefined,
      alternatives: slot.alternatives.map((alt, a) => {
        const food = foods.get(alt.food_id);
        const setAlt = (patch: Partial<typeof alt>) => setSlot(i, { alternatives: slot.alternatives.map((x, n) => (n === a ? { ...x, ...patch } : x)) });
        return {
          key: `s${i}a${a}`,
          name: food?.name.ar ?? "صنف غير موجود",
          // While editing the field stays a field (empty = «تلقائي»); read-only, an empty amount reads «تلقائي».
          auto: !canEdit && alt.qty === "",
          qty: qtyInput(alt.qty, (qty) => setAlt({ qty }), "تلقائي"),
          portion: portionSelect(food, alt.portion_id, (portion_id) => setAlt({ portion_id })),
          values: alt.qty === "" ? null : rowValues(food, alt.portion_id, alt.qty),
          actions: canEdit && <button className="crmBtn quiet" onClick={() => setSlot(i, { alternatives: slot.alternatives.filter((_, n) => n !== a) })} type="button">حذف</button>
        };
      })
    };
  });
  const total = mealTotals(form.slots, foods);

  return (
    <>
      <section className="crmCard" data-tone="sage">
        <header>
          <span className="crmDot" /><h2>الوجبات</h2><span className="crmPill tone spacer">{templates.length}</span>
          {canEdit && <button className="crmBtn primary" onClick={() => { setForm(BLANK); setFoods(new Map()); setPicking(null); setEditing("new"); setMessage(null); }} type="button">+ وجبة جديدة</button>}
        </header>
        {templates.length > 0 && (
          <div className="crmPad"><label className="crmField"><span>بحث</span><input onChange={(e) => setQ(e.target.value)} placeholder="اسم الوجبة" value={q} /></label></div>
        )}
        {templates.length === 0 ? <p className="crmEmpty">لا وجبات بعد.</p> : shown.length === 0 ? <p className="crmEmpty">لا نتائج.</p> : (
          <div className="crmMealTableWrap">
            <table className="crmMealTable">
              <thead><tr><th>الوجبة</th><th>الوقت</th><th className="n">سعرات</th><th className="n">بروتين</th><th className="n">نشويات</th><th className="n">دهون</th><th /></tr></thead>
              <tbody>
                {shown.map((t) => (
                  <tr key={t.id}>
                    <td className="name">{t.name.ar}</td>
                    <td>{t.default_time ? <bdi dir="ltr">{t.default_time}</bdi> : ""}</td>
                    <td className="n">{dash(t.totals?.kcal)}</td>
                    <td className="n">{dash(t.totals?.protein)}</td>
                    <td className="n">{dash(t.totals?.carb)}</td>
                    <td className="n">{dash(t.totals?.fat)}</td>
                    <td className="act">
                      <span style={{ display: "inline-flex", gap: 4 }}>
                        <button className="crmBtn quiet" onClick={() => void open(t.id)} type="button">{canEdit ? "تعديل" : "عرض"}</button>
                        {canEdit && <button className="crmBtn quiet" onClick={() => void open(t.id, true)} type="button">نسخ</button>}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {message && !editing && <p className={message.ok ? "crmRowDetail crmPad" : "crmEmpty"} role="status">{message.text}</p>}
      </section>

      {editing && (
        <section className="crmCard" data-tone="forest" ref={editor} style={{ scrollMarginTop: 60 }}>
          <header>
            <span className="crmDot" /><h2>{editing === "new" ? "وجبة جديدة" : form.name}</h2>
          </header>
          <div className="crmPad" style={{ display: "grid", gap: 12 }}>
            {editing !== "new" && <p className="crmRowDetail">التعديل يصل لمن تُسجَّل من الآن. خطط المنتسبات الحالية لا تتغيّر.</p>}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <label className="crmField" style={{ flex: 2, minWidth: 180 }}><span>اسم الوجبة</span><input disabled={!canEdit} maxLength={200} onChange={(e) => setForm({ ...form, name: e.target.value })} value={form.name} /></label>
              <label className="crmField" style={{ width: 120 }}><span>الوقت</span><input dir="ltr" disabled={!canEdit} onChange={(e) => setForm({ ...form, time: e.target.value })} placeholder="08:00" value={form.time} /></label>
              <label className="crmField" style={{ flex: 3, minWidth: 200 }}><span>ملاحظة للمنتسبة</span><input disabled={!canEdit} maxLength={200} onChange={(e) => setForm({ ...form, note: e.target.value })} value={form.note} /></label>
            </div>
            {canEdit && (
              <FoodPicker label="أضيفي صنف" onPick={(food) => {
                remember(food);
                setForm((f) => ({ ...f, slots: [...f.slots, { slot_type: "protein", food_id: food.id, portion_id: food.portions[0]?.id ?? "", qty: "1", alternatives: [] }] }));
                setMessage(null);
              }} />
            )}
            <MacroSummary title="مجموع الوجبة" totals={total} />
            <MealTable empty="لا أصناف بعد — ابحثي عن صنف وأضيفيه." rows={rows} />
            {canEdit && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="crmBtn primary" disabled={busy} onClick={() => void save()} type="button">{busy ? "لحظة…" : "احفظي الوجبة"}</button>
                <button className="crmBtn quiet" onClick={() => { setEditing(null); setPicking(null); setMessage(null); }} type="button">إلغاء</button>
              </div>
            )}
            {!canEdit && <button className="crmBtn quiet" onClick={() => setEditing(null)} style={{ justifySelf: "start" }} type="button">إغلاق</button>}
            {message && <p className={message.ok ? "crmRowDetail" : "crmEmpty"} role="status">{message.text}</p>}
          </div>
        </section>
      )}
    </>
  );
}
