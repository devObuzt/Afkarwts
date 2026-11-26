import { notFound } from "next/navigation";
import { requireUser } from "@/app/lib/users/current";
import { can } from "@/app/lib/users/permissions";
import { listLabels } from "@/app/lib/labels/store";
import { listFollowups } from "@/app/lib/journeys/followups";
import { getMember } from "@/app/lib/db";
import { SmsBlast } from "./SmsBlast";

export const dynamic = "force-dynamic";

export default async function SmsPage() {
  // نفس البوابة المزدوجة تبع المسار: بيبعت **و**بيشوف كل الجمهور.
  const user = await requireUser("messages.send");
  if (!can(user, "people.all")) {
    notFound();
  }

  // المسار مش قائمة إرسال — وبينشال من الاختيار أصلاً مش بينرفض بعدين.
  const labels = listLabels().filter((label) => label.kind !== "path" && label.memberCount > 0);

  const queue = listFollowups({ kind: "sms" }).map((item) => {
    const member = getMember(item.memberId);
    return { ...item, memberName: member?.name ?? "", memberPhone: member?.phone ?? "" };
  });
  const provider = process.env.SMS_PROVIDER ?? "none";

  return (
    <div className="crmPage">
      <header className="crmHead">
        <h1>إرسال SMS</h1>
        <p>لملصق أو أكثر. المعاينة بتعرض العدد الفعلي والتكلفة قبل أي إرسال.</p>
      </header>
      <SmsBlast labels={labels} />

      {/*
        طابور الـSMS البديلة.
        🔑 **قراءة بس — بالمقصود.** هاي رسائل المنظومة بتبعتها لحالها
        لما الواتساب يفشل، فما في قرار بشري عليها. اللي فيه قرار هي
        **المهمة** اللي بتنفتح معها، ومحلّها ملف الشخص حيث الزرّين.
        كانت بـ`/journeys` القديمة، وضلّت تنعمل بلا ما حدا يشوفها.
      */}
      <section className="crmCard" data-tone="slate">
        <header>
          <span className="crmDot" />
          <h2>طابور الـSMS البديلة</h2>
          <span className="crmPill tone spacer">{queue.length}</span>
        </header>

        {provider === "none" ? (
          <p className="crmNote" style={{ margin: "0 16px 12px" }}>
            ما في مزوّد SMS مركّب — هاي محاكاة. بتطلع فعلياً لما تنحط اعتمادات إنفورو.
          </p>
        ) : null}

        {queue.length === 0 ? (
          <p className="crmEmpty">ما في إشي بالطابور.</p>
        ) : (
          queue.map((item) => (
            <div className="crmRow" key={item.id}>
              <div className="grow">
                <div className="crmRowTitle">
                  <bdi>{item.memberName || item.memberPhone}</bdi>
                </div>
                <div className="crmRowDetail">
                  {item.reason}
                  {item.error ? ` · ${item.error}` : ""}
                </div>
              </div>
              <span className="crmPill tone">{STATE_TEXT[item.state] ?? item.state}</span>
            </div>
          ))
        )}
      </section>
    </div>
  );
}

const STATE_TEXT: Record<string, string> = {
  queued: "بالطابور",
  sent: "انبعتت",
  failed: "فشلت",
  open: "مفتوحة",
  done: "انتهت"
};
