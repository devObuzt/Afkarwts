"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * إضافة جهة اتصال بالإيد.
 *
 * 🔴 كانت موجودة بالإنبوكس القديم وبس. بالنيو كان في **استيراد ملف
 * فقط** — يعني رقم واحد جديد (وحدة حكت بالتلفون، منتسبة انضمّت لدفعة)
 * بدّه ملف CSV، أو بدّه حدا يفتح الشاشة القديمة.
 *
 * ⚠️ **الرقم بينتحقّق هون شكلياً بس.** المنظومة بتصلّح المفتاح
 * وبتوحّد الشكل على السيرفر، والرقم الغلط بينكشف أول رسالة ما بتوصل —
 * فما منوعد بأكثر من اللي منقدر نفحصه.
 */
export function AddPerson() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function add() {
    setBusy(true);
    setError("");
    const response = await fetch("/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), phone: phone.trim(), notes: notes.trim() })
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string; member?: { id: number } };
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "ما زبطت الإضافة.");
      return;
    }
    setOpen(false);
    setName("");
    setPhone("");
    setNotes("");
    if (payload.member?.id) {
      router.push(`/new/people/${payload.member.id}`);
      return;
    }
    router.refresh();
  }

  if (!open) {
    return (
      <button className="crmBtn primary" onClick={() => setOpen(true)} type="button">
        ضيفي جهة اتصال
      </button>
    );
  }

  return (
    <div className="crmCard crmPad" style={{ display: "grid", gap: 10 }}>
      <label>
        الاسم
        <input onChange={(event) => setName(event.target.value)} style={{ display: "block", width: "100%", marginTop: 4 }} value={name} />
      </label>

      <label>
        رقم الهاتف
        <input
          dir="ltr"
          inputMode="tel"
          onChange={(event) => setPhone(event.target.value)}
          placeholder="+972 5X XXX XXXX"
          style={{ display: "block", width: "100%", marginTop: 4 }}
          value={phone}
        />
      </label>

      <label>
        ملاحظات (اختياري)
        <textarea
          onChange={(event) => setNotes(event.target.value)}
          rows={2}
          style={{ display: "block", width: "100%", marginTop: 4 }}
          value={notes}
        />
      </label>

      {error ? <p className="crmError">{error}</p> : null}

      <div style={{ display: "flex", gap: 8 }}>
        <button className="crmBtn primary" disabled={busy || !phone.trim()} onClick={() => void add()} type="button">
          {busy ? "…" : "ضيفي"}
        </button>
        <button className="crmBtn" onClick={() => setOpen(false)} type="button">
          إلغاء
        </button>
      </div>
    </div>
  );
}
