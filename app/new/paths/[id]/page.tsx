import { requireUser } from "@/app/lib/users/current";
import { can } from "@/app/lib/users/permissions";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/app/lib/db";
import { journeyFunnel, journeyLabel, stepBreakdown } from "@/app/lib/journeys/report";
import { listForms } from "@/app/lib/forms/store";
import { getJourney, journeySendCount } from "@/app/lib/journeys/store";
import { cleanPathForm } from "@/app/lib/journeys/clean-path";
import { formLinkByEnrollment, formLinkState, owedFormLinks } from "@/app/lib/journeys/form-link";
import { count, day, members as memberCount } from "../../format";
import { AddMembers } from "./AddMembers";
import { Members, type MemberRow } from "./Members";
import { Report } from "./Report";
import { SendToCarriers } from "./SendToCarriers";
import { RunControls } from "../RunControls";

export const dynamic = "force-dynamic";

export default async function CohortPage({
 params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("journeys.view");

  const journeyId = Number((await params).id);
  const journey = getJourney(journeyId);

  if (!journey) {
    notFound();
  }

  const label = journeyLabel(journeyId);
  // A path and its registration form meet at the group.
  /**
   * 🔑 استمارة **المسار** أولاً، وبعدها استمارة المجموعة.
   *
   * المجموعة بتقدر تحمل أكتر من استمارة (دفعة راحت + دفعة اليوم)،
   * و`find` بترجّع أول وحدة بالترتيب — يعني الكرت بيقدر يوديكي على
   * تقرير الدفعة القديمة وإنتِ بتظنّيه تقرير اليوم.
   */
  const ownForm = cleanPathForm(journeyId);
  const forms = listForms();
  const form = (ownForm ? forms.find((candidate) => candidate.id === ownForm) : null)
    ?? forms.find((candidate) => candidate.groupId === journey.groupId);
  const funnel = journeyFunnel(journeyId);
  // مين مستحق رابط استمارة ولسّه ما أخده — بتقرا صفر لأي مسار مش كلين.
  const owedNow = journey.status === "draft" ? owedFormLinks(journeyId).length : 0;
  /**
   * 🔴 **«انبعت» مش «وصل».** حالة الصفّ بتنكتب لما ميتا تقبل الطلب،
   * والموت بيجي بالويبهوك بعدها — فبلا هالسطر، رقم ناقص خانة بيضل
   * «انبعتت» بالشاشة وما حدا بيعرف إنها بلا استمارة.
   */
  const links = form ? formLinkState(journeyId) : { reached: 0, failed: [] };
  /**
   * 🔑 **الجواب لازم يكون جنب الاسم، مش بعدّاد.** «مين وصلته الاستمارة
   * ومين لأ» كان بدّه فتح واتساب أو قراءة القاعدة — صار سطر تحت كل
   * منتسبة، وفلتر بيعزل اللي محتاجين تدخّل.
   */
  const linkByEnrollment = formLinkByEnrollment(journeyId);
  const steps = stepBreakdown(journeyId);

  const members = getDb()
    .prepare(
      `SELECT m.id AS member_id, e.id AS enrollment_id, m.name, e.state, e.stop_reason,
              (SELECT COUNT(*) FROM journey_sends s WHERE s.enrollment_id = e.id AND s.state = 'sent') AS sent,
              (SELECT COUNT(*) FROM journey_sends s JOIN messages msg ON msg.id = s.message_id
                WHERE s.enrollment_id = e.id AND msg.status = 'read') AS read,
              (SELECT COUNT(*) FROM messages msg
                WHERE msg.member_id = m.id AND msg.direction = 'incoming') AS replied
         FROM journey_enrollments e
         JOIN members m ON m.id = e.member_id
        WHERE e.journey_id = ?
        ORDER BY CASE e.state WHEN 'stopped' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, m.name`
    )
    .all(journeyId)
    // 🔴 **صفوف `node:sqlite` مش كائنات عادية — بروتوتايبها `null`.**
    // بتقرا وبتطبع زي أي كائن، بس ما بتعدّي من سيرفر كومبوننت لكلاينت
    // كومبوننت: React بترمي «Only plain objects … can be passed». والبناء
    // ما بيمسكها — التايب نفسه، والعطل وقت التشغيل.
    .map((row) => ({ ...(row as MemberRow) })) as MemberRow[];

  return (
    <div className="crmPage wide">
      <Link className="crmBack" href="/new/paths">
        ← المسارات
      </Link>

      <header className="crmHead" style={{ display: "flex", gap: 14, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div style={{ flex: "999 1 240px" }}>
        <h1>{label.group}</h1>
        <p>
          <bdi>{label.name}</bdi> · بدأ {day(`${journey.anchorDate}T00:00:00.000Z`)} · {memberCount(funnel.enrolled)}
        </p>
        </div>
        {/* الضمّ جنب اسم المسار: هون بتعرف على أي مسار إنت واقف — وكبسة
            «أضف» بعيدة عن اسمه هي كبسة بتضيف على مسار ما حدا أكّده. */}
        {/* نفس شروط المسار بالخادم — كبسة بترجّع 403 دايماً أسوأ من
            كبسة مش موجودة. */}
        {can(user, "journeys.manage") && can(user, "people.edit") && can(user, "people.all") && (
          <AddMembers journeyId={journeyId} />
        )}
      </header>

      {/* 🔴 **مسودّة بتبيّن زي مسار شغّال.** الصفحة بتعرض المنتسبين
          والتقرير والإحصاءات، والمشغّل بيمرّ على `status = 'active'`
          وبس — فولا رسالة بتطلع وولا رابط استمارة بيوصل، وما في ولا
          علامة. «كلين 17.1» قعدت هيك خمس أيام. فالشريط هون، فوق كل
          إشي، وبيقول **كم وحدة مستنية** مش بس إنها مسودّة. */}
      {journey.status === "draft" && (
        <section className="crmCard crmPad" style={{ display: "grid", gap: 10 }}>
          <p className="crmError">
            هاد المسار <strong>مسودّة</strong> — ولا رسالة رح تطلع منه، ولا رابط استمارة بيوصل اللي بتنضمّ.
            {owedNow > 0
              ? ` حالياً ${count(owedNow, {
                  none: "",
                  one: "منتسبة وحدة مستنية",
                  two: "منتسبتين مستنيات",
                  few: "منتسبات مستنيات",
                  many: "منتسبة مستنية"
                })} رابط الاستمارة.`
              : ""}
          </p>
          <span>
            <RunControls journeyId={journeyId} status={journey.status} />
          </span>
        </section>
      )}

      {/* 🔑 تقرير الاستمارات مش بس تقرير — هو مصدر اللي بينبعت لشركات
          التوصيل. فالملفات والإرسال بكرت واحد، و**أول سكشن بالصفحة**
          (قرار وسام 07.12.2026، بعد ما شافه تحت): هاد اللي بيفوت
          عشانه — يطلّع القوائم ويبعت — فما بيصير يكون آخر إشي بينزل
          عليه، ولا بدّه يفوت جوّا التقرير لكل ملف.

          الملفات نفسها اللي جوّا التقرير بالضبط — نفس المسارات ونفس
          الحراس — مش نسخة تانية بتفرق عنها بالصمت. */}
      {form && (
        <section
          className="crmCard crmPad"
          style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}
        >
          <div style={{ flex: "999 1 220px" }}>
            <h2 style={{ margin: 0, fontSize: 16 }}>الاستمارات والتوصيل</h2>
            <p className="crmNote" style={{ marginTop: 4 }}>
              القوائم بتنبنى من التسجيلات المقبولة، وبترتيب مسار التوصيل.
            </p>
          </div>
          {linkByEnrollment.size > 0 && (
            <p className="crmNote" style={{ flex: "1 1 100%", margin: 0 }}>
              رابط الاستمارة:{" "}
              {[
                ["عبّوا", [...linkByEnrollment.values()].filter((state) => state === "filled").length],
                ["وصلهن", [...linkByEnrollment.values()].filter((state) => state === "read" || state === "delivered").length],
                ["طالع", [...linkByEnrollment.values()].filter((state) => state === "sent").length],
                ["ما وصل", [...linkByEnrollment.values()].filter((state) => state === "failed").length],
                ["لسّه ما انبعت", [...linkByEnrollment.values()].filter((state) => state === "waiting").length]
              ]
                .filter(([, value]) => Number(value) > 0)
                .map(([label, value]) => `${value} ${label}`)
                .join(" · ")}
              {" — "}التفصيل جنب كل اسم بلستة المنتسبين.
            </p>
          )}

          {links.failed.length > 0 && (
            <div className="crmError" role="alert" style={{ flex: "1 1 100%" }}>
              <strong>رابط الاستمارة ما وصل لـ{links.failed.length} من المنتسبات</strong> — ميتا رمت الرسالة، وغالباً الرقم ناقص أو غلط:{" "}
              {/* 🔒 الاسم بيبيّن زي ما هو بلستة المنتسبات تحت، بس **الرقم
                  للي إله صلاحية يشوف تفاصيل الناس** — هو اللي بيقدر
                  يصلّحه أصلاً. */}
              {links.failed
                .map((row) => (can(user, "people.view") ? `${row.name || "بلا اسم"} (${row.phone})` : row.name || "بلا اسم"))
                .join(" · ")}
              . صلّحي الرقم من صفحة المنتسبة والرابط بينبعت لحاله بالتيك الجاي.
            </div>
          )}
          <span style={{ display: "flex", gap: 8, flexWrap: "wrap", marginInlineStart: "auto" }}>
            <Link className="crmBtn quiet" href={`/new/forms/${form.id}/report`}>
              تقرير الاستمارات
            </Link>
            <a className="crmBtn" href={`/api/forms/${form.id}/export`}>
              تنزيل Excel
            </a>
            <a className="crmBtn" href={`/api/forms/${form.id}/word?kit=juices`}>
              وورد · العصائر
            </a>
            <a className="crmBtn" href={`/api/forms/${form.id}/word?kit=delivery`}>
              وورد · التوصيل
            </a>
            <SendToCarriers formId={form.id} />
          </span>
        </section>
      )}

      <section className="crmGrid">
        {[
          { label: "أُرسلت", value: funnel.sent, tone: "forest" },
          { label: "وصلت", value: funnel.reached, tone: "sage" },
          { label: "قُرئت", value: funnel.read, tone: "clay" },
          { label: "ردّوا", value: funnel.replied, tone: "olive" }
        ].map((stat) => (
          <div className="crmCard crmTile crmPad" data-tone={stat.tone} key={stat.label} style={{ flex: "1 1 160px" }}>
            <div className="figure">{stat.value}</div>
            <div className="crmRowDetail">{stat.label}</div>
          </div>
        ))}
      </section>

      <div className="crmSplit">
        <div className="main">
          <Members
            rows={members.map((row) => ({ ...row, formLink: linkByEnrollment.get(row.enrollment_id) ?? null }))}
          />
        </div>

        <div className="side">
          {Object.keys(funnel.stopped).length > 0 && (
            <dl className="crmCard crmPad crmFacts">
              {Object.entries(funnel.stopped).map(([reason, count]) => (
                <div key={reason} style={{ display: "contents" }}>
                  <dt>{reason}</dt>
                  <dd>{count}</dd>
                </div>
              ))}
            </dl>
          )}

          <div className="crmCard crmPad">
            <RunControls canDelete={journeySendCount(journeyId) === 0} journeyId={journeyId} status={journey.status} />
            <p className="crmNote" style={{ marginTop: 10 }}>
              تعديل الخطوات بيغيّر كل مسار لسّه ما بعت هاي الخطوة.
            </p>
            <Link className="crmBtn" href={`/new/paths/edit/${journey.templateId}`} style={{ marginTop: 8 }}>
              تحرير الخطوات
            </Link>
          </div>
        </div>
      </div>

      <Report funnel={funnel} journeyId={journeyId} steps={steps} />
    </div>
  );
}
