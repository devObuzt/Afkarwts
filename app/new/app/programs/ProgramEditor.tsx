"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AppProgram } from "@/app/lib/afkar-app/person";
import { nutritionError, parseAmount, type AppFood, type AppProgramFull, type AppTemplate, type AppTemplateRow, type Goals, type ProgramForm } from "@/app/lib/afkar-app/nutrition";
import { rowValues, runningKcal, sumValues, weighInEvery } from "@/app/lib/afkar-app/meal-math";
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
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const editor = useRef<HTMLElement>(null);

  // The editor opens under the list: a long list would hide that anything happened.
  useEffect(() => { if (editing) editor.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [editing]);

  const byId = useMemo(() => new Map(templates.map((t) => [t.id, t])), [templates]);
  const ids = form.days[0]?.meal_template_ids ?? [];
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

  async function save() {
    setBusy(true);
    setMessage(null);
    const response = await fetch(editing === "new" ? "/api/app-programs" : `/api/app-programs/${editing}`, {
      method: editing === "new" ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form)
    }).catch(() => null);
    const body = response ? await response.json().catch(() => ({})) : {};
    setBusy(false);
    if (!response?.ok) return setMessage({ ok: false, text: body.error === "DAY" ? "أضيفي وجبة واحدة على الأقل." : nutritionError(body.error ?? "UNREACHABLE") });
    setMessage({ ok: true, text: "حُفظ التفريط." });
    setEditing(null);
    setForm(BLANK);
    router.refresh();
  }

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

  const known = ids.map((id) => byId.get(id)?.totals);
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
              <label className="crmField" style={{ flex: 2, minWidth: 180 }}><span>اسم التفريط</span><input disabled={!canEdit} maxLength={200} onChange={(e) => setForm({ ...form, name: e.target.value })} value={form.name} /></label>
              <label className="crmField" style={{ flex: 1, minWidth: 150 }}><span>رمز بالإنجليزية (لا يتغيّر)</span><input dir="ltr" disabled={!canEdit || editing !== "new"} maxLength={40} onChange={(e) => setForm({ ...form, key: e.target.value })} placeholder="extra-1500" value={form.key} /></label>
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
              return (
                <div key={`${id}-${i}`} style={{ display: "grid", gap: 8, padding: 10, border: "1.5px solid var(--line)", borderRadius: 14 }}>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <button aria-expanded={isOpen} className="crmBtn quiet" onClick={() => void toggle(i, id)} type="button">{isOpen ? "▾" : "▸"}</button>
                    <strong style={{ flex: 1, minWidth: 140 }}>{t?.name.ar ?? "وجبة غير موجودة"}{t?.default_time && <span className="crmRowDetail"> · <bdi dir="ltr">{t.default_time}</bdi></span>}</strong>
                    <span className="crmRowDetail">
                      سعرات {dash(t?.totals?.kcal)} · بروتين {dash(t?.totals?.protein)} · نشويات {dash(t?.totals?.carb)} · دهون {dash(t?.totals?.fat)}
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
                  {isOpen && (d === undefined ? <p className="crmRowDetail">لحظة…</p> : d === "error" ? <p className="crmEmpty">{nutritionError("UNREACHABLE")}</p> : <MealTable rows={mealRows(d)} empty="وجبة بلا أصناف." />)}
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
            {canEdit && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="crmBtn primary" disabled={busy || (hadDays > 1 && !confirmed)} onClick={() => void save()} type="button">{busy ? "لحظة…" : "احفظي التفريط"}</button>
                <button className="crmBtn quiet" onClick={() => { setEditing(null); setMessage(null); }} type="button">إلغاء</button>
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
