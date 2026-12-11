"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * عمود «شركة التوصيل» — قرار على **البلد** مش على الصفّ.
 *
 * 🔑 لهيك التغيير بيعمل `router.refresh()`: كل صفوف نفس البلد
 * بالجدول بتتغيّر معه، والمستخدم لازم يشوف هاد صار. تحديث الخانة
 * لحالها كان بيخلّي الجدول يكذب على حاله.
 */
const OPTIONS = [
  { key: "", label: "—" },
  { key: "shad1", label: "شدوان" },
  { key: "roadfn", label: "رود فينيتي" }
];

export function CarrierCell({
  carrier,
  formId,
  learned,
  town
}: {
  carrier: string | null;
  formId: number;
  /** مختار بالإيد (مش مستنتج من جدول المناطق) — بينعلّم بنقطة. */
  learned: boolean;
  town: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!town.trim()) {
    // بلا بلد ما في إشي ينتعلّم — والقائمة كانت بتحفظ على مفتاح فاضي.
    return <td className="noteCell carrierCell">—</td>;
  }

  async function choose(value: string) {
    setBusy(true);
    setError("");
    const response = await fetch(`/api/forms/${formId}/town-carrier`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ town, carrier: value || null })
    });
    setBusy(false);
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? "ما انحفظ.");
      return;
    }
    router.refresh();
  }

  return (
    <td className="noteCell carrierCell" title={error || (learned ? `محدّدة بالإيد لـ«${town}»` : town)}>
      <select
        aria-label={`شركة التوصيل لـ${town}`}
        className={learned ? "carrierPick set" : "carrierPick"}
        disabled={busy}
        onChange={(event) => void choose(event.target.value)}
        value={carrier ?? ""}
      >
        {OPTIONS.map((option) => (
          <option key={option.key || "none"} value={option.key}>
            {option.label}
          </option>
        ))}
      </select>
    </td>
  );
}
