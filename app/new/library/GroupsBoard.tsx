"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * أزرار المجموعة: إنشاء · تسمية · حذف.
 *
 * 🔴 كانت بالإنبوكس القديم وبس — بالنيو المجموعات **بتنقرا** وبتنعمل
 * وحدة جوّا شاشة الاستيراد. يعني «افتحي مجموعة جديدة» أو «صلّحي اسم
 * مكتوب غلط» كانوا بدهن الشاشة القديمة.
 *
 * 🔑 **أزرار بس، والصفوف بتضل من السيرفر.** صفّ المجموعة فيه رابط
 * للمنتسبين ورابط لتقرير استمارتها — بناؤه من جديد بالعميل معناه نسخة
 * تانية من نفس الصفّ بتختلف عنه مع الوقت.
 */

export type GroupRow = { id: number; name: string; memberCount: number };

function useGroupCall() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError("");
    const response = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
    setBusy(false);
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      setError(payload.error ?? "ما زبطت.");
      return false;
    }
    router.refresh();
    return true;
  }

  return { call, busy, error, setError };
}

export function NewGroup() {
  const { call, busy, error } = useGroupCall();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");

  async function create() {
    if (await call("/api/groups", "POST", { name: name.trim() })) {
      setName("");
      setOpen(false);
    }
  }

  if (!open) {
    return (
      <button className="crmBtn quiet spacer" onClick={() => setOpen(true)} type="button">
        مجموعة جديدة
      </button>
    );
  }

  return (
    <span className="spacer" style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
      <input
        aria-label="اسم المجموعة"
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            void create();
          }
          if (event.key === "Escape") {
            setOpen(false);
          }
        }}
        placeholder="اسم المجموعة"
        value={name}
      />
      <button className="crmBtn primary" disabled={busy || !name.trim()} onClick={() => void create()} type="button">
        {busy ? "…" : "افتحي"}
      </button>
      <button className="crmBtn" onClick={() => setOpen(false)} type="button">
        إلغاء
      </button>
      {error ? <span className="crmError">{error}</span> : null}
    </span>
  );
}

export function GroupActions({ group }: { group: GroupRow }) {
  const { call, busy, error } = useGroupCall();
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(group.name);

  async function rename() {
    if (await call(`/api/groups/${group.id}`, "PATCH", { name: draft.trim() })) {
      setRenaming(false);
    }
  }

  async function remove() {
    // التأكيد بالاسم: أسماء المجموعات متشابهة («كلين 13.12» جانب «كلين
    // 15.11»)، وكبسة غلط على سطر جانب سطر ما بينرجع عنها.
    if (
      !window.confirm(
        `تنحذف مجموعة «${group.name}»؟ المنتسبين بيضلّوا بمحلّهم — بتنحذف المجموعة بس.`
      )
    ) {
      return;
    }
    await call(`/api/groups/${group.id}`, "DELETE");
  }

  if (renaming) {
    return (
      <span style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <input
          aria-label="الاسم الجديد"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              void rename();
            }
            if (event.key === "Escape") {
              setRenaming(false);
            }
          }}
          value={draft}
        />
        <button className="crmBtn primary" disabled={busy || !draft.trim()} onClick={() => void rename()} type="button">
          حفظ
        </button>
        <button className="crmBtn" onClick={() => setRenaming(false)} type="button">
          إلغاء
        </button>
        {error ? <span className="crmError">{error}</span> : null}
      </span>
    );
  }

  return (
    <span style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
      <button
        className="crmBtn quiet"
        onClick={() => {
          setDraft(group.name);
          setRenaming(true);
        }}
        type="button"
      >
        تسمية
      </button>
      <button className="crmBtn quiet" disabled={busy} onClick={() => void remove()} type="button">
        حذف
      </button>
      {error ? <span className="crmError">{error}</span> : null}
    </span>
  );
}
