"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { hueOf, initials } from "../../format";

/**
 * قائمة المنتسبين — **مطوية افتراضياً على آخر خمسة.**
 *
 * 🔑 **الصفحة مش قائمة أسماء — هي لوحة المسار.** بـ«Clean 13.12» في
 * 111 منتسب، فالقائمة الكاملة كانت بتدفش الأرقام والتقرير تحت شاشتين،
 * وهنّي اللي بيفوت وسام عشانهن. فالافتراضي آخر خمسة (أحدث مين انضم)،
 * و«شوف الكل» بتفتح الباقي لما يلزم.
 *
 * والعنوان نفسه كبسة بتطوي السكشن كلّه وبتسكرول عليه — لأنّ لمّا تطوي
 * قائمة طويلة وإنت واقف بنصّها، بتوقع بفراغ وما بتعرف وين صرت.
 */

/**
 * ⚠️ **بلا تلفون.** الصف بينسرسل كامل للمتصفّح لمّا يعدّي لكلاينت
 * كومبوننت — فأي حقل مش معروض بيضل بالحمولة بلا سبب. الشاشة بتعرض
 * الاسم والحالة والعدّادات وبس.
 */
export type MemberRow = {
  member_id: number;
  /** معرّف الانتساب — **بيرتّب بالأقدمية**: أكبر رقم = أحدث انتساب. */
  enrollment_id: number;
  name: string;
  state: string;
  stop_reason: string | null;
  sent: number;
  read: number;
  replied: number;
};

const STATE: Record<string, { label: string; pill: string }> = {
  active: { label: "مستمر", pill: "crmPill live" },
  stopped: { label: "متوقف", pill: "crmPill alert" },
  completed: { label: "أنهى", pill: "crmPill" },
  removed: { label: "أُزيل", pill: "crmPill" }
};

const PREVIEW = 5;

export function Members({ rows }: { rows: MemberRow[] }) {
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(false);
  const section = useRef<HTMLElement>(null);

  // بالفتح وبالطي — الاتنين بيرجّعوا العنوان لأعلى الشاشة، مش بس الفتح.
  //
  // 🔑 **والسكرول بعد ما ينرسم الطيّ مش معه.** لو انبعت مع الكبسة،
  // بيحسب المكان على الطول القديم وبعدها بتنكمش القائمة تحته — فبتوقع
  // تحت السكشن وما بتشوفه. `useEffect` بتشتغل بعد ما React تثبّت
  // الرسمة، فالمكان صحيح. و`first` عشان ما يسكرول عند أول فتح للصفحة.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    section.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [open]);

  // 🔑 **الترتيب المعروض مش ترتيب الأقدمية.** القائمة الكاملة بتحط
  // الموقوفين فوق (هنّي اللي بدهن تدخّل)، فـ«آخر خمسة» لازم تتحسب من
  // رقم الانتساب لحاله — أخد أول خمسة من المعروض بيعطي «أول» مش «آخر».
  const latest = [...rows].sort((a, b) => b.enrollment_id - a.enrollment_id).slice(0, PREVIEW);
  const shown = all ? rows : latest;
  const more = rows.length - latest.length;

  return (
    <section className="crmCard crmCollapsible" data-tone="clay" ref={section}>
      <header>
        <button
          aria-controls="cohort-members"
          aria-expanded={open}
          className="crmCardToggle"
          onClick={() => setOpen((was) => !was)}
          type="button"
        >
          <span className="crmDot" />
          <h2>المنتسبين</h2>
          <span className="crmPill tone spacer">{rows.length}</span>
          <span aria-hidden="true" className="crmChevron" data-open={open ? "yes" : "no"}>
            ⌄
          </span>
        </button>
      </header>

      {open && (
        <div id="cohort-members">
          {rows.length === 0 ? (
            <p className="crmEmpty">ولا وحدة بالمجموعة لهلق.</p>
          ) : (
            <>
              {shown.map((row) => (
                <Link className="crmRow" href={`/new/people/${row.member_id}`} key={row.member_id}>
                  <span className="crmAvatar" data-hue={hueOf(row.name)}>
                    {initials(row.name)}
                  </span>
                  <span className="grow">
                    <span className="crmRowTitle" style={{ display: "block" }}>
                      {row.name}
                    </span>
                    <span className="crmRowDetail" style={{ display: "block" }}>
                      {row.sent} أُرسلت · {row.read} قُرئت · {row.replied} ردّ
                      {row.stop_reason ? ` · ${row.stop_reason}` : ""}
                    </span>
                  </span>
                  <span className={STATE[row.state]?.pill ?? "crmPill"}>
                    {STATE[row.state]?.label ?? row.state}
                  </span>
                </Link>
              ))}

              {more > 0 && (
                <div className="crmPad" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <button className="crmBtn quiet" onClick={() => setAll((was) => !was)} type="button">
                    {all ? `رجّع آخر ${PREVIEW}` : `شوف الكل · ${rows.length}`}
                  </button>
                  {!all && <span className="crmNote">آخر {PREVIEW} انضمّوا · وفي {more} كمان.</span>}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
