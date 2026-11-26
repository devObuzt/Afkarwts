"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * إنشاء حملة.
 *
 * 🔴 كانت بالإنبوكس القديم وبس — النيو كانت بتعرض الحملات وبتوقّف
 * وبتشغّل، وما بتعمل وحدة.
 *
 * 🔑 **الحملة مش `/new/bulk`.** الـbulk بتبعت لمجموعة **فوراً** ومرة
 * وحدة. الحملة بتبعت **بسقف يومي** وبتقدر تتكرّر — فمجموعة من ألف
 * بتوصلها على أيام بدل ما تضرب بسقف ميتا اليومي وتنكسر بنصّها.
 *
 * ⚠️ **والسقف اليومي بيتحدّد من ميتا مش مننا.** الشاشة بتعرض المقترح
 * والسقف الفعلي، والسيرفر بيحصر اللي ينكتب بينهن — فرقم مكتوب بالإيد
 * ما بيقدر يتعدّى ما تسمح به ميتا.
 */

type Group = { id: number; name: string; memberCount: number };
type Template = { name: string; language: string; status: string; bodyText: string; paramCount: number };

export function NewCampaign({ groups }: { groups: Group[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [groupId, setGroupId] = useState<number | "">("");
  const [mode, setMode] = useState<"template" | "text">("template");
  const [text, setText] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [templates, setTemplates] = useState<Template[]>([]);
  const [dailyLimit, setDailyLimit] = useState<number | "">("");
  const [suggested, setSuggested] = useState<number | null>(null);
  const [ceiling, setCeiling] = useState<number | null>(null);
  const [repeatMode, setRepeatMode] = useState<"once" | "daily" | "weekly">("once");
  const [startsAt, setStartsAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) {
      return;
    }
    void (async () => {
      const limits = await fetch("/api/limits").then((response) => (response.ok ? response.json() : null));
      if (limits) {
        setSuggested(limits.suggested ?? null);
        setCeiling(limits.dailyLimit ?? null);
        setDailyLimit((current) => (current === "" ? limits.suggested ?? "" : current));
      }
      const payload = await fetch("/api/templates").then((response) => (response.ok ? response.json() : null));
      if (payload) {
        setTemplates((payload.templates ?? []).filter((item: Template) => item.status === "APPROVED"));
      }
    })();
  }, [open]);

  const template = templates.find((item) => item.name === templateName);

  async function create() {
    setBusy(true);
    setError("");
    const response = await fetch("/api/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId,
        mode,
        text: mode === "text" ? text : undefined,
        templateName: mode === "template" ? templateName : undefined,
        templateLanguage: mode === "template" ? template?.language : undefined,
        // أول قيمة اسمها، زي باقي المنظومة. القيم الباقية بتضل فاضية
        // لحد ما تنطلب — قالب بأكثر من بارامتر بينبعت من شاشة القوالب.
        bodyParams:
          mode === "template" && template
            ? Array.from({ length: template.paramCount }, (_, at) => (at === 0 ? "{{name}}" : ""))
            : undefined,
        bodyPreview: mode === "template" ? template?.bodyText : undefined,
        dailyLimit: dailyLimit === "" ? undefined : Number(dailyLimit),
        startsAt: startsAt || null,
        repeatMode
      })
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "ما زبطت.");
      return;
    }
    setOpen(false);
    setGroupId("");
    setText("");
    setTemplateName("");
    router.refresh();
  }

  const ready = groupId !== "" && (mode === "text" ? text.trim().length > 0 : Boolean(templateName));

  if (!open) {
    return (
      <button className="crmBtn primary" onClick={() => setOpen(true)} type="button">
        حملة جديدة
      </button>
    );
  }

  return (
    <section className="crmCard crmPad" style={{ display: "grid", gap: 10 }}>
      <label>
        لمين
        <select
          onChange={(event) => setGroupId(event.target.value ? Number(event.target.value) : "")}
          style={{ display: "block", width: "100%", marginTop: 4 }}
          value={groupId}
        >
          <option value="">اختاري مجموعة…</option>
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name} ({group.memberCount})
            </option>
          ))}
        </select>
      </label>

      <div style={{ display: "flex", gap: 12 }}>
        <label>
          <input checked={mode === "template"} onChange={() => setMode("template")} type="radio" /> قالب معتمد
        </label>
        <label>
          <input checked={mode === "text"} onChange={() => setMode("text")} type="radio" /> نص حر
        </label>
      </div>

      {mode === "template" ? (
        <label>
          القالب
          <select
            onChange={(event) => setTemplateName(event.target.value)}
            style={{ display: "block", width: "100%", marginTop: 4 }}
            value={templateName}
          >
            <option value="">اختاري قالب…</option>
            {templates.map((item) => (
              <option key={`${item.name}:${item.language}`} value={item.name}>
                {item.name}
              </option>
            ))}
          </select>
          {template ? <span className="crmRowDetail">{template.bodyText.slice(0, 140)}</span> : null}
        </label>
      ) : (
        <>
          <label>
            النص
            <textarea
              onChange={(event) => setText(event.target.value)}
              rows={3}
              style={{ display: "block", width: "100%", marginTop: 4 }}
              value={text}
            />
          </label>
          <p className="crmNote" style={{ margin: 0 }}>
            🔴 النص الحر بيوصل بس للي كتبتلنا خلال 24 ساعة. الباقي ميتا بتقبل الرسالة وبترميها بلا أي خطأ.
          </p>
        </>
      )}

      <label>
        السقف اليومي
        <input
          inputMode="numeric"
          onChange={(event) => setDailyLimit(event.target.value ? Number(event.target.value) : "")}
          style={{ display: "block", marginTop: 4 }}
          type="number"
          value={dailyLimit}
        />
        <span className="crmRowDetail" style={{ display: "block", marginTop: 4 }}>
          {suggested !== null && ceiling !== null
            ? `المقترح ${suggested} · وسقف ميتا ${ceiling}`
            : "بنجيب السقف من ميتا…"}
        </span>
      </label>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <label>
          التكرار
          <select
            onChange={(event) => setRepeatMode(event.target.value as "once" | "daily" | "weekly")}
            style={{ display: "block", marginTop: 4 }}
            value={repeatMode}
          >
            <option value="once">مرة وحدة</option>
            <option value="daily">كل يوم</option>
            <option value="weekly">كل أسبوع</option>
          </select>
        </label>

        <label>
          تبلش (اختياري)
          <input
            onChange={(event) => setStartsAt(event.target.value)}
            style={{ display: "block", marginTop: 4 }}
            type="datetime-local"
            value={startsAt}
          />
        </label>
      </div>

      {error ? <p className="crmError">{error}</p> : null}

      <div style={{ display: "flex", gap: 8 }}>
        <button className="crmBtn primary" disabled={busy || !ready} onClick={() => void create()} type="button">
          {busy ? "…" : "شغّلي الحملة"}
        </button>
        <button className="crmBtn" onClick={() => setOpen(false)} type="button">
          إلغاء
        </button>
      </div>
    </section>
  );
}
