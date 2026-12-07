import { requireUser } from "@/app/lib/users/current";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/app/lib/db";
import { journeyFunnel, journeyLabel, stepBreakdown } from "@/app/lib/journeys/report";
import { listForms } from "@/app/lib/forms/store";
import { getJourney, journeySendCount } from "@/app/lib/journeys/store";
import { day, hueOf, initials, members as memberCount } from "../../format";
import { Report } from "./Report";
import { SendToCarriers } from "./SendToCarriers";
import { RunControls } from "../RunControls";

export const dynamic = "force-dynamic";

type MemberRow = {
  member_id: number;
  name: string;
  phone: string;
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

export default async function CohortPage({
 params }: { params: Promise<{ id: string }> }) {
  await requireUser("journeys.view");

  const journeyId = Number((await params).id);
  const journey = getJourney(journeyId);

  if (!journey) {
    notFound();
  }

  const label = journeyLabel(journeyId);
  // A path and its registration form meet at the group.
  const form = listForms().find((candidate) => candidate.groupId === journey.groupId);
  const funnel = journeyFunnel(journeyId);
  const steps = stepBreakdown(journeyId);

  const members = getDb()
    .prepare(
      `SELECT m.id AS member_id, m.name, m.phone, e.state, e.stop_reason,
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
    .all(journeyId) as MemberRow[];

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
      </header>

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
          <section className="crmCard" data-tone="clay">
            <header>
              <span className="crmDot" />
              <h2>المنتسبين</h2>
              <span className="crmPill tone spacer">{members.length}</span>
            </header>
            {members.length === 0 ? (
              <p className="crmEmpty">ولا وحدة بالمجموعة لهلق.</p>
            ) : (
              members.map((row) => (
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
                  <span className={STATE[row.state]?.pill ?? "crmPill"}>{STATE[row.state]?.label ?? row.state}</span>
                </Link>
              ))
            )}
          </section>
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
