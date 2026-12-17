"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * جهة اتصال جديدة — من جوّا لوحة الواتساب.
 *
 * 🔴 **كانت موجودة بس بمكان تاني.** الإضافة بالإيد عايشة على
 * `/new/people` («ضيفي جهة اتصال») — ووسام دوّر عليها باللوحة وما
 * لقاها (17.12). واللحظة اللي بتلزم فيها هي بالضبط اللحظة اللي هو
 * فيها بالإنبوكس: حدا حكى بالتلفون أو إجا من إعلان، وبدّه يبعتلّه
 * قالب هلّق مش بعد ما يفوت على شاشة تانية ويرجع.
 *
 * 🔑 **والرقم الموجود مش خطأ — هو الجواب.** `reuse` بترجّع المنتسب
 * القايم بدل `UNIQUE constraint failed`، فالكبسة بتفتح محادثته.
 *
 * ⚠️ المحادثة الجديدة **ما بتبيّن بالقائمة** — `listThreads` بتشترط
 * آخر رسالة (`last.id IS NOT NULL`)، فجهة اتصال بلا ولا رسالة ما إلها
 * صف. لهيك بنفتحها مباشرة بدل ما نستنى قائمة ما رح تعرضها.
 */
export function NewContact({
  onOpen
}: {
  onOpen: (member: { id: number; name: string; phone: string }) => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => setMounted(true), []);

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

  async function add() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), phone: phone.trim(), notes: notes.trim(), reuse: true })
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        existed?: boolean;
        member?: { id: number; name: string; phone: string };
      };
      if (!response.ok || !payload.member) {
        setError(payload.error ?? "ما زبطت الإضافة.");
        return;
      }
      setOpen(false);
      setName("");
      setPhone("");
      setNotes("");
      onOpen(payload.member);
    } catch {
      setError("ما وصلنا للمنظومة.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        className="waNew"
        onClick={() => setOpen(true)}
        title="جهة اتصال جديدة — بتنفتح محادثتها على طول"
        type="button"
      >
        ＋
      </button>

      {open &&
        mounted &&
        createPortal(
          /* الغلاف `crm` إجباري: قواعد النافذة كلها مكتوبة `.crm .crmModal…`. */
          <div className="crm crmPortal">
            <div
              className="crmModalWrap"
              onClick={(event) => event.target === event.currentTarget && setOpen(false)}
            >
              <div aria-modal="true" className="crmModal" role="dialog">
                <h3>جهة اتصال جديدة</h3>

                <div className="addGrid">
                  <label>
                    <span>الاسم</span>
                    <input onChange={(event) => setName(event.target.value)} placeholder="سلام حاج" value={name} />
                  </label>
                  <label>
                    <span>الرقم</span>
                    <input
                      className="crmLtr"
                      inputMode="tel"
                      onChange={(event) => setPhone(event.target.value)}
                      placeholder="0526993229"
                      value={phone}
                    />
                  </label>
                </div>

                <label className="addField">
                  <span>ملاحظات (اختياري)</span>
                  <textarea onChange={(event) => setNotes(event.target.value)} rows={2} value={notes} />
                </label>

                <p className="crmNote">
                  بتنضاف كـ<strong>جهة اتصال</strong> — مش منتسبة. التحويل لمنتسبة بيصير من زر «تحويل لمنتسب» على
                  محادثتها، بعد الدفع والمنتَج.
                </p>

                {error && <p className="crmError">{error}</p>}

                <div className="crmModalRow">
                  <button className="crmBtn quiet" onClick={() => setOpen(false)} type="button">
                    إلغاء
                  </button>
                  <button
                    className="crmBtn primary"
                    disabled={busy || !phone.trim()}
                    onClick={() => void add()}
                    type="button"
                  >
                    {busy ? "عم نضيف…" : "ضيفي وافتحي المحادثة"}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
