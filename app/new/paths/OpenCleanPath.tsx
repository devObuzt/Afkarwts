"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * فتح دفعة كلين بكبسة.
 *
 * دفعة كلين تلات إشي: مجموعة، استمارة، ومسار. كانوا بينفتحوا من تلات
 * شاشات، وبينهن فخّ بيوقع كل دفعة — تاريخ المرساة. هون بينكتب **يوم
 * البداية** (أحد) وبس، والباقي بينحسب.
 *
 * 🔑 **والمجموعة والاستمارة بينفع يكونوا موجودين.** الدفعة بالعادة
 * بتبلّش قبل المسار: الاستمارة بتنفتح ورابطها بينبعت وبتنعبّى،
 * والمنتسبات بينضافوا لمجموعة. لهيك في اختيار «موجودة» — بلاه كان فتح
 * الدفعة بيعمل رابط تاني لنفس الكلين واستمارة فاضية قبال وحدة فيها
 * التسليمات.
 *
 * ⚠️ **التاريخ محصور بالأحد** لأنّ كلين بيبلش الأحد دايماً، والفحص
 * بالسيرفر كمان. والشاشة بتعرض الأربعاء اللي رح تطلع فيه أول رسالة
 * قبل الكبس — عشان ما يكون في مفاجأة بتاريخ ما حدا شافه.
 *
 * 🔴 **وبالآخر بتسأل: نشغّلها؟** الدفعة بتنفتح **مسودّة**، والمسودّة
 * بتنحفظ وما بتشتغل: المشغّل بيمرّ على `status = 'active'` وبس، فما
 * بينبعت ولا رابط استمارة ولا ولا رسالة — بينما الشاشة بتعرض الدفعة
 * وتقرير الاستمارات بيمتلي عادي مع كل ضمّ. يعني كل إشي شكله ماشي.
 *
 * صار فعلياً: «كلين 17.1» قعدت مسودّة **خمس أيام** (20→25.12)،
 * انضمّوا عليها منتسبين، وولا وحدة أخدت رابط استمارتها. ولحظة ما
 * انكبس «شغّل» طلعوا كلهن بأول دورة. وسام: «على الأغلب ما في سبب إنه
 * ما يشغّلوش المسار لما يفتحوه» — فالسؤال بينسأل هون، بلحظة الفتح،
 * بدل ما يضل خيار ما حدا بيمرّ عليه.
 */

type GroupOption = { id: number; name: string; members: number; journeyId: number | null };
type FormOption = {
  id: number;
  name: string;
  token: string;
  groupId: number;
  groupName: string;
  submissions: number;
  journeyId: number | null;
};

export function OpenCleanPath() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [groups, setGroups] = useState<GroupOption[]>([]);
  const [forms, setForms] = useState<FormOption[]>([]);
  const [groupMode, setGroupMode] = useState<"new" | "pick">("new");
  const [formMode, setFormMode] = useState<"new" | "pick">("new");
  const [groupId, setGroupId] = useState("");
  const [formId, setFormId] = useState("");

  /** الدفعة اللي لسّه انفتحت — موجودة يعني نافذة «نشغّلها؟» مفتوحة. */
  const [opened, setOpened] = useState<{ journeyId: number; name: string; startDate: string } | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState("");
  // البورتال بينزل على `document.body`، وهاد مش موجود وقت الرندر على
  // الخادم — فما بينرسم إلا بعد ما يركّب.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // الموجود بينجاب لمّا تنفتح اللوحة — مش مع كل رندر للصفحة.
  useEffect(() => {
    if (!open) {
      return;
    }
    let live = true;
    void fetch("/api/paths/clean")
      .then((response) => (response.ok ? response.json() : { groups: [], forms: [] }))
      .then((payload: { groups?: GroupOption[]; forms?: FormOption[] }) => {
        if (!live) {
          return;
        }
        setGroups(payload.groups ?? []);
        setForms(payload.forms ?? []);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [open]);

  const weekday = startDate ? new Date(`${startDate}T00:00:00Z`).getUTCDay() : null;
  const sunday = weekday === 0;
  const firstMessage = sunday ? shift(startDate, -4) : "";

  const pickedGroup = groups.find((group) => String(group.id) === groupId) ?? null;
  const pickedForm = forms.find((form) => String(form.id) === formId) ?? null;
  const ready =
    sunday && (groupMode === "new" || Boolean(pickedGroup)) && (formMode === "new" || Boolean(pickedForm));

  async function create() {
    setBusy(true);
    setError("");
    const response = await fetch("/api/paths/clean", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startDate,
        groupId: groupMode === "pick" ? Number(groupId) : null,
        formId: formMode === "pick" ? Number(formId) : null
      })
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string; journeyId?: number; name?: string };
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "ما زبطت.");
      return;
    }
    setOpen(false);
    const wasStart = startDate;
    setStartDate("");
    setGroupMode("new");
    setFormMode("new");
    setGroupId("");
    setFormId("");
    if (payload.journeyId) {
      // 🔑 **ما منروح على المسار قبل ما نسأل.** التحويل لصفحة المسار
      // كان بيخلّي القرار «كبسة بمكان تاني»، وهي اللي انتنست.
      setOpened({ journeyId: payload.journeyId, name: payload.name ?? "", startDate: wasStart });
      return;
    }
    router.refresh();
  }

  /** «شغّلي المسار إسا» — نفس مسار `RunControls`، بلحظة الفتح. */
  async function startNow() {
    if (!opened) {
      return;
    }
    setStarting(true);
    setStartError("");
    const response = await fetch(`/api/journeys/${opened.journeyId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "active" })
    });
    setStarting(false);
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      // 🔴 الدفعة **انفتحت** حتى لو التشغيل فشل — فالرسالة بتقول هيك،
      // وبتضل كبسة «روحي عالمسار» شغّالة. بلاها بيبان كإنّ كل إشي فشل
      // وبينفتح دفعة تانية فوق الأولى.
      setStartError(payload.error ?? "ما زبط التشغيل — الدفعة انفتحت، شغّليها من صفحة المسار.");
      return;
    }
    goToPath();
  }

  function goToPath() {
    const id = opened?.journeyId;
    setOpened(null);
    setStartError("");
    if (id) {
      router.push(`/new/paths/${id}`);
    }
    router.refresh();
  }

  /* 🔑 **النافذة بتنرسم بالحالتين** — اللوحة بتنسكّر لحظة ما الدفعة
     تنفتح (`setOpen(false)`)، فلو كانت جوّا فرع «مفتوحة» كان السؤال
     ما بينعرض أبداً: بتنفتح الدفعة وبتختفي الشاشة وخلص. */
  const dialog =
    opened && mounted
      ? createPortal(
          /* الغلاف `crm` إجباري: البورتال برّا غلاف الصفحة، وقواعد
             النافذة كلها مكتوبة `.crm .crmModal…`. */
          <div className="crm crmPortal">
            <div className="crmModalWrap">
              <div aria-modal="true" className="crmModal" role="dialog">
                <h3>الدفعة انفتحت — بتشغّليها إسا؟</h3>

                <p className="crmNote" style={{ marginTop: 4 }}>
                  {opened.name ? <bdi>{opened.name}</bdi> : "الدفعة"}
                  {opened.startDate ? ` · بتبلّش الأحد ${arabicDate(opened.startDate)}` : ""}
                </p>

                {/* 🔴 الجملة اللي كانت ناقصة: «مسودّة» ما إلها معنى
                    واضح بالشاشة، والنتيجة إنّ كل إشي بيبان ماشي. */}
                <p className="crmError" style={{ marginTop: 10 }}>
                  لحد ما تشغّليها، المسار <strong>مسودّة</strong>: بتنحفظ وما بتشتغل — ولا رابط استمارة بيوصل اللي
                  بتنضمّ، ولا ولا رسالة بتطلع. وتقرير الاستمارات بيمتلي عادي، فما بيبيّن إنّ في إشي واقف.
                </p>

                {/* شو بيصير فعلاً عند التشغيل — بلا وعد كاذب إنّه «ما
                    بيبعت إشي». رابط الاستمارة **بيطلع فوراً** لكل
                    منضمّة، ورسائل البرنامج بتستنى تواريخها. */}
                <p className="crmNote" style={{ marginTop: 10 }}>
                  التشغيل معناه: كل وحدة انضمّت أو بتنضمّ بتاخد رابط استمارتها خلال دقايق، ورسائل البرنامج بتطلع
                  بتواريخها —{" "}
                  {opened.startDate ? `أول وحدة الأربعاء ${arabicDate(shift(opened.startDate, -4))}` : "أوّلها قبل البداية بأربع أيام"}.
                </p>

                {startError ? (
                  <p className="crmError" style={{ marginTop: 10 }}>
                    {startError}
                  </p>
                ) : null}

                <div className="crmModalRow">
                  <button className="crmBtn primary" disabled={starting} onClick={() => void startNow()} type="button">
                    {starting ? "…" : "شغّلي المسار إسا"}
                  </button>
                  <button className="crmBtn quiet" disabled={starting} onClick={goToPath} type="button">
                    لاحقاً — روحي عالمسار
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  if (!open) {
    return (
      <>
        <button className="crmBtn primary" onClick={() => setOpen(true)} type="button">
          افتحي دفعة كلين
        </button>
        {dialog}
      </>
    );
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      {dialog}
      <label>
        يوم بداية الكلين
        <input
          onChange={(event) => setStartDate(event.target.value)}
          style={{ display: "block", marginTop: 4 }}
          type="date"
          value={startDate}
        />
        <span className="crmRowDetail" style={{ display: "block", marginTop: 4 }}>
          {!startDate
            ? "لازم يكون يوم أحد — كلين بيبلش الأحد."
            : sunday
              ? `أول رسالة بتطلع الأربعاء ${arabicDate(firstMessage)}، والأسبوع بيبلش الأحد ${arabicDate(startDate)}.`
              : `هاد يوم ${DAY_NAMES[weekday ?? 0]} — لازم أحد.`}
        </span>
      </label>

      <fieldset style={{ border: "none", padding: 0, margin: 0, display: "grid", gap: 6 }}>
        <strong>المجموعة</strong>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input checked={groupMode === "new"} onChange={() => setGroupMode("new")} type="radio" />
          مجموعة جديدة{startDate && sunday ? ` باسم «كلين ${arabicDate(startDate)}»` : ""}
        </label>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input checked={groupMode === "pick"} onChange={() => setGroupMode("pick")} type="radio" />
          مجموعة موجودة
        </label>
        {groupMode === "pick" ? (
          <>
            <select onChange={(event) => setGroupId(event.target.value)} value={groupId}>
              <option value="">اختاري مجموعة…</option>
              {groups.map((group) => (
                <option disabled={Boolean(group.journeyId)} key={group.id} value={group.id}>
                  {group.name} — {group.members} منتسبة
                  {group.journeyId ? ` · ماخودة بمسار #${group.journeyId}` : ""}
                </option>
              ))}
            </select>
            <span className="crmRowDetail">
              {pickedGroup
                ? `الدفعة رح تبيّن باسم «${pickedGroup.name}» — اسم المجموعة، مش التاريخ.`
                : "مجموعات الدفعات وبس — المسار ما بيسجّل من غيرها."}
            </span>
          </>
        ) : null}
      </fieldset>

      <fieldset style={{ border: "none", padding: 0, margin: 0, display: "grid", gap: 6 }}>
        <strong>الاستمارة</strong>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input checked={formMode === "new"} onChange={() => setFormMode("new")} type="radio" />
          استمارة جديدة برابط جديد
        </label>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input checked={formMode === "pick"} onChange={() => setFormMode("pick")} type="radio" />
          استمارة موجودة — نفس الرابط اللي انبعت
        </label>
        {formMode === "pick" ? (
          <>
            <select onChange={(event) => setFormId(event.target.value)} value={formId}>
              <option value="">اختاري استمارة…</option>
              {forms.map((form) => (
                <option disabled={Boolean(form.journeyId)} key={form.id} value={form.id}>
                  {form.name} — {form.submissions} تسليم
                  {form.groupName ? ` · ${form.groupName}` : ""}
                  {form.journeyId ? ` · مربوطة بمسار #${form.journeyId}` : ""}
                </option>
              ))}
            </select>
            <span className="crmRowDetail">
              {pickedForm
                ? pickedGroup && pickedForm.groupId !== pickedGroup.id
                  ? `⚠️ هاي الاستمارة على مجموعة «${pickedForm.groupName}» — رح تنحوّل لمجموعة «${pickedGroup.name}».`
                  : `الرابط بيضل /f/${pickedForm.token} — نفس اللي انبعت للمنتسبات.`
                : "الاستمارة اللي رابطها انبعت خلص، عشان ما ينفتح رابط تاني لنفس الدفعة."}
            </span>
          </>
        ) : null}
      </fieldset>

      {error ? <p className="crmError">{error}</p> : null}

      <div style={{ display: "flex", gap: 8 }}>
        <button className="crmBtn primary" disabled={busy || !ready} onClick={() => void create()} type="button">
          {busy ? "…" : "افتحي الدفعة"}
        </button>
        <button className="crmBtn" onClick={() => setOpen(false)} type="button">
          إلغاء
        </button>
      </div>
    </div>
  );
}

const DAY_NAMES = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

function shift(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day) + days * 86400000).toISOString().slice(0, 10);
}

function arabicDate(iso: string) {
  const [, month, day] = iso.split("-");
  return `${Number(day)}.${Number(month)}`;
}
