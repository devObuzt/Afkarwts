"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createPortal } from "react-dom";
import { KIND_TONE, type LabelKind } from "@/app/lib/labels/kinds";
import { ago, hueOf, initials } from "../format";

type Person = {
  id: number;
  name: string;
  phone: string;
  city: string;
  files: number;
  unread: number;
  coach: string;
  lastAt: string | null;
  optOutAt: string | null;
  labels: Array<{ id: number; name: string; kind: string }>;
};

type Impact = {
  id: number;
  name: string;
  phone: string;
  messages: number;
  payments: number;
  groups: number;
  submissions: number;
  activePaths: number;
  blocked: string;
};

type Done = {
  deleted: Array<{ id: number; name: string; phone: string }>;
  skipped: Array<{ id: number; name: string; phone: string; reason: string }>;
};

/**
 * لائحة المنتسبين، ومعها **وضع التنظيف**.
 *
 * طلب وسام (17.12): صفوف التجربة اللي بتتخلّف من الفحص على الإنتاج
 * لازم تنشال من الداتا، وحذفهن وحدة وحدة من المحادثة مش حلّ.
 *
 * 🔑 **الحذف بيمرق على معاينة إجبارية.** الكبسة الأولى بتسأل الخادم
 * شو معلّق بكل واحد (رسائل · دفعات · مجموعات · استمارات · مسار
 * شغّال)، والجواب بينعرض كما هو؛ الكبسة التانية بس هي اللي بتمحي.
 * التأكيد بكبسة لحاله بيتكبس بالعادة — اللي بيوقّف الإيد هو إنّك
 * تشوف شو رح يروح.
 *
 * ⚠️ **والاختيار بيضيع مع الصفحة.** اللي ينختار بصفحة ٢ ما بينحمل
 * معه لصفحة ٣: الحذف بيشتغل على اللي قدّام العين، مش على لائحة
 * بتكبر بالخلفية.
 */
export function PeopleRows({ canDelete, people }: { canDelete: boolean; people: Person[] }) {
  const router = useRouter();
  const [cleaning, setCleaning] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [preview, setPreview] = useState<Impact[] | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [force, setForce] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function toggle(id: number) {
    setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  async function ask() {
    setBusy(true);
    setError("");
    const response = await fetch("/api/members/erase-many", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: picked })
    });
    const payload = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "ما زبطت المعاينة.");
      return;
    }
    setForce(false);
    setPreview(payload.preview ?? []);
  }

  async function erase() {
    setBusy(true);
    setError("");
    const response = await fetch("/api/members/erase-many", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: picked, go: true, force })
    });
    const payload = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "ما زبط الحذف.");
      return;
    }
    setPreview(null);
    setDone(payload as Done);
    setPicked([]);
    router.refresh();
  }

  const blockedCount = (preview ?? []).filter((row) => row.blocked).length;

  return (
    <>
      {canDelete && (
        <div className="crmSearch" style={{ justifyContent: "flex-end", gap: 8 }}>
          {cleaning && picked.length > 0 && (
            <button className="crmBtn danger" disabled={busy} onClick={() => void ask()} type="button">
              احذف المختارين ({picked.length})
            </button>
          )}
          <button
            className={cleaning ? "crmBtn quiet primary" : "crmBtn quiet"}
            onClick={() => {
              setCleaning(!cleaning);
              setPicked([]);
              setDone(null);
              setError("");
            }}
            type="button"
          >
            {cleaning ? "خلصت — رجوع" : "تنظيف"}
          </button>
        </div>
      )}

      {error && <p className="crmError">{error}</p>}

      {done && (
        <div className="crmCard crmPad">
          <p className="crmRowTitle">انمحى {done.deleted.length}.</p>
          {done.skipped.length > 0 && (
            <ul className="crmModalList">
              {done.skipped.map((row) => (
                <li key={row.id}>
                  {row.name || row.phone} — ما انمحى: {row.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <section className="crmCard">
        {people.length === 0 ? (
          <p className="crmEmpty">لا توجد نتائج. جرّب اسماً أقصر أو أزل الفلتر.</p>
        ) : (
          people.map((person) => {
            const body = (
              <>
                <span className="crmAvatar" data-hue={hueOf(person.name)}>
                  {initials(person.name.trim() || person.phone)}
                </span>
                <span className="grow">
                  <span className="crmRowTitle" style={{ display: "block" }}>
                    {person.name.trim() || person.phone}
                    {person.unread > 0 && (
                      <span className="crmPill alert" style={{ marginInlineStart: 8 }}>
                        {person.unread} جديد
                      </span>
                    )}
                    {person.optOutAt && (
                      <span
                        className="crmPill warn"
                        style={{ marginInlineStart: 8 }}
                        title={`طلب إيقاف الرسائل ${ago(person.optOutAt)}`}
                      >
                        أوقف الرسائل
                      </span>
                    )}
                  </span>
                  <span className="crmRowDetail" style={{ display: "block" }}>
                    <span className="crmLtr">{person.phone}</span>
                    {person.city ? ` · ${person.city}` : ""}
                    {person.coach ? ` · ${person.coach}` : ""}
                    {person.files ? ` · ${person.files} ملف` : ""}
                  </span>
                  {person.labels.length > 0 && (
                    <span style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 5 }}>
                      {person.labels.slice(0, 4).map((label) => (
                        <span
                          className="crmPill"
                          data-tone={KIND_TONE[label.kind as LabelKind] ?? "forest"}
                          key={label.id}
                          style={{ background: "var(--tone-wash)", color: "var(--tone-ink)", fontSize: 11 }}
                        >
                          <bdi>{label.name}</bdi>
                        </span>
                      ))}
                    </span>
                  )}
                </span>
                <span className="crmWhen">{person.lastAt ? ago(person.lastAt) : "بلا محادثة"}</span>
              </>
            );

            /*
             * 🔑 **بوضع التنظيف الصف بيوقف يكون رابط.** لو ضلّ رابط،
             * أول كبسة بتفتح البروفايل وبتضيّع الاختيار كله — وهاد
             * بالضبط اللي بيخلّي الواحد يكبس «احذف» بعجلة.
             */
            return cleaning ? (
              <label className="crmRow" key={person.id} style={{ cursor: "pointer" }}>
                <input
                  checked={picked.includes(person.id)}
                  onChange={() => toggle(person.id)}
                  style={{ marginInlineEnd: 10, width: 18, height: 18 }}
                  type="checkbox"
                />
                {body}
              </label>
            ) : (
              <Link className="crmRow" href={`/new/people/${person.id}`} key={person.id}>
                {body}
              </Link>
            );
          })
        )}
      </section>

      {preview && <ErasePreview
        blockedCount={blockedCount}
        busy={busy}
        force={force}
        onClose={() => setPreview(null)}
        onErase={() => void erase()}
        onForce={setForce}
        rows={preview}
      />}
    </>
  );
}

/** نفس سبب البورتال بشاشة التحويل: النافذة ما بتنحبس بسياق تكديس فوقها. */
function ErasePreview({
  blockedCount,
  busy,
  force,
  onClose,
  onErase,
  onForce,
  rows
}: {
  blockedCount: number;
  busy: boolean;
  force: boolean;
  onClose: () => void;
  onErase: () => void;
  onForce: (value: boolean) => void;
  rows: Impact[];
}) {
  const going = rows.filter((row) => force || !row.blocked).length;

  return createPortal(
    <div className="crm crmPortal">
      <div className="cnvWrap" onClick={onClose} role="presentation">
        <div className="crmModal" onClick={(event) => event.stopPropagation()} role="presentation">
          <h3>بينمحوا من الداتا — بلا رجعة</h3>
          <p className="crmRowDetail">
            الصفّ بيروح ومعه محادثته وملفاته ومحلّه بالمجموعات. الدفعات بتضل بالدفاتر وبتنفكّ عنه،
            والاستمارة بتضل بتقريرها.
          </p>

          <ul className="crmModalList">
            {rows.map((row) => (
              <li key={row.id}>
                <strong>{row.name || "بلا اسم"}</strong> <span className="crmLtr">{row.phone}</span>
                {" — "}
                {[
                  row.messages ? `${row.messages} رسالة` : "بلا محادثة",
                  row.groups ? `${row.groups} مجموعة` : "",
                  row.submissions ? `${row.submissions} استمارة` : "",
                  row.payments ? `${row.payments} دفعة` : ""
                ]
                  .filter(Boolean)
                  .join(" · ")}
                {row.blocked && <strong> · 🔒 {row.blocked}</strong>}
              </li>
            ))}
          </ul>

          {blockedCount > 0 && (
            <label className="crmField" style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
              <input checked={force} onChange={(event) => onForce(event.target.checked)} type="checkbox" />
              <span>امحي كمان الـ{blockedCount} الممنوعين — عارف إنهم منتسبين حقيقيين</span>
            </label>
          )}

          <div className="crmModalRow">
            <button className="crmBtn quiet" disabled={busy} onClick={onClose} type="button">
              رجوع
            </button>
            <button className="crmBtn danger" disabled={busy || going === 0} onClick={onErase} type="button">
              {busy ? "عم بنمحي…" : `امحي ${going}`}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
