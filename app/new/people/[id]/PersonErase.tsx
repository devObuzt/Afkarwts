"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * حذف المنتسب من صفحته.
 *
 * كان موجود بالمحادثة وبس — وسام دوّر عليه (17.12) وما لقاه، لأنّ
 * المطرح الطبيعي اللي بتروحله لمّا تقرّر تشيل واحد هو صفحته.
 *
 * 🔑 **كتابة الرقم هي الحارس، مش الكبسة.** نفس قاعدة `deleteMember`:
 * المعرّف رقم ما بيقراه حدا، وهاي العملية الوحيدة بالمنظومة اللي
 * بتمحي تاريخ إنسان كامل — فالفحص بيكلّف المستخدم لا شي وبيخلّي حذف
 * الشخص الغلط بدّه أكثر من غلطة مطبعية.
 */
export function PersonErase({
  files,
  memberId,
  messages,
  name,
  phone,
  submissions
}: {
  files: number;
  memberId: number;
  messages: number;
  name: string;
  phone: string;
  submissions: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function erase() {
    setBusy(true);
    setError("");
    const response = await fetch(`/api/members/${memberId}?phone=${encodeURIComponent(typed.trim())}`, {
      method: "DELETE"
    });
    const payload = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "ما زبط الحذف.");
      return;
    }
    // الصف راح — ما في صفحة ترجعلها.
    router.push("/new/people");
    router.refresh();
  }

  if (!open) {
    return (
      <div className="crmCard crmPad">
        <button className="crmBtn danger" onClick={() => setOpen(true)} type="button">
          احذف {name.trim() || "هذا المنتسب"} من الداتا
        </button>
      </div>
    );
  }

  return (
    <div className="crmCard crmPad">
      <p className="crmRowTitle">بينمحى من الداتا — بلا رجعة</p>
      <p className="crmRowDetail">
        {[
          messages ? `${messages} رسالة` : "بلا محادثة",
          files ? `${files} ملف` : "",
          submissions ? `${submissions} استمارة بتضل بتقريرها` : ""
        ]
          .filter(Boolean)
          .join(" · ")}
        . الدفعات بتضل بالدفاتر وبتنفكّ عنه.
      </p>
      <label className="crmField">
        <span>اكتب رقمه بالكامل للتأكيد</span>
        <input
          className="crmLtr"
          onChange={(event) => setTyped(event.target.value)}
          placeholder={phone}
          value={typed}
        />
      </label>
      {error && <p className="crmError">{error}</p>}
      <div className="crmModalRow">
        <button
          className="crmBtn quiet"
          disabled={busy}
          onClick={() => {
            setOpen(false);
            setTyped("");
            setError("");
          }}
          type="button"
        >
          رجوع
        </button>
        <button className="crmBtn danger" disabled={busy || !typed.trim()} onClick={() => void erase()} type="button">
          {busy ? "عم بنمحي…" : "امحيه"}
        </button>
      </div>
    </div>
  );
}
