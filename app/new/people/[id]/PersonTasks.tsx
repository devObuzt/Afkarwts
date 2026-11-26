"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ago } from "../../format";

/**
 * المهام المفتوحة — وإغلاقها.
 *
 * 🔴 **كانت بتُعرض وبس.** المنظومة بتفتح مهمة لما رسالة ما توصل، وشاشة
 * اليوم وملف الشخص بيعرضوها — بس ولا زر يسكّرها كان بالنيو. يعني كل
 * مهمة بتفتح بتضل مفتوحة للأبد والعدّاد بيكبر، فبتصير الشاشة اللي
 * شغلها «شو لازم تعملي اليوم» لائحة ما حدا بيقراها. الزرّين كانوا
 * بـ`/journeys` القديمة وبس.
 *
 * - **تواصلنا** بتسكّر المهمة وبتكتب شو صار.
 * - **رجّعيها للمسار** بتسكّرها **وبترجّع** المنتسبة تاخد رسائلها، لأنّ
 *   المسار كان وقّف عنها لما فشل الإرسال.
 *
 * والملاحظة بتنكتب على المهمة المسكّرة: «تواصلنا» بلا شو صار بتفقد
 * السبب اللي عشانه انفتحت.
 */

import type { PersonTask } from "@/app/lib/people";

export function PersonTasks({ tasks }: { tasks: PersonTask[] }) {
  const router = useRouter();
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState("");

  async function act(id: number, action: "resolve" | "resume") {
    setBusy(id);
    setError("");
    const response = await fetch(`/api/journeys/followups/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, note: notes[id] ?? "" })
    });
    setBusy(null);
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      setError(payload.error ?? "ما زبطت.");
      return;
    }
    router.refresh();
  }

  return (
    <section className="crmCard" data-tone="clay">
      <header>
        <span className="crmDot" />
        <h2>مهام مفتوحة</h2>
        <span className="crmPill tone spacer">{tasks.length}</span>
      </header>

      {error ? <p className="crmError" style={{ margin: "0 16px" }}>{error}</p> : null}

      {tasks.map((task) => (
        <div className="crmRow" key={task.id} style={{ flexWrap: "wrap", gap: 8 }}>
          <div className="grow" style={{ minWidth: 220 }}>
            <div className="crmRowTitle">{task.reason || "متابعة"}</div>
            <div className="crmRowDetail">
              {task.kind === "sms" ? "رسالة SMS بديلة" : "تواصل يدوي"} · {ago(task.createdAt)}
              {task.body && task.body !== task.reason ? ` · ${task.body.slice(0, 120)}` : ""}
            </div>
          </div>

          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <input
              aria-label="شو صار"
              onChange={(event) => setNotes({ ...notes, [task.id]: event.target.value })}
              placeholder="شو صار؟"
              style={{ minWidth: 160 }}
              value={notes[task.id] ?? ""}
            />
            <button
              className="crmBtn primary"
              disabled={busy === task.id}
              onClick={() => void act(task.id, "resolve")}
              type="button"
            >
              تواصلنا
            </button>
            <button
              className="crmBtn"
              disabled={busy === task.id}
              onClick={() => void act(task.id, "resume")}
              title="بتسكّر المهمة وبترجّعها تاخد رسائل المسار"
              type="button"
            >
              رجّعيها للمسار
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
