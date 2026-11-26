"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * فتح دفعة كلين بكبسة.
 *
 * دفعة كلين تلات إشي: مجموعة، استمارة، ومسار. كانوا بينفتحوا من تلات
 * شاشات، وبينهن فخّ بيوقع كل دفعة — تاريخ المرساة. هون بينكتب **يوم
 * البداية** (أحد) وبس، والباقي بينحسب.
 *
 * ⚠️ **التاريخ محصور بالأحد** لأنّ كلين بيبلش الأحد دايماً، والفحص
 * بالسيرفر كمان. والشاشة بتعرض الأربعاء اللي رح تطلع فيه أول رسالة
 * قبل الكبس — عشان ما يكون في مفاجأة بتاريخ ما حدا شافه.
 */
export function OpenCleanPath() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const weekday = startDate ? new Date(`${startDate}T00:00:00Z`).getUTCDay() : null;
  const sunday = weekday === 0;
  const firstMessage = sunday ? shift(startDate, -4) : "";

  async function create() {
    setBusy(true);
    setError("");
    const response = await fetch("/api/paths/clean", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startDate })
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string; journeyId?: number };
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "ما زبطت.");
      return;
    }
    setOpen(false);
    setStartDate("");
    if (payload.journeyId) {
      router.push(`/new/paths/${payload.journeyId}`);
      return;
    }
    router.refresh();
  }

  if (!open) {
    return (
      <button className="crmBtn primary" onClick={() => setOpen(true)} type="button">
        افتحي دفعة كلين
      </button>
    );
  }

  return (
    <div style={{ display: "grid", gap: 10 }}>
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

      {error ? <p className="crmError">{error}</p> : null}

      <div style={{ display: "flex", gap: 8 }}>
        <button className="crmBtn primary" disabled={busy || !sunday} onClick={() => void create()} type="button">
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
