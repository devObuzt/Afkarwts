import { requireUser } from "@/app/lib/users/current";
import Link from "next/link";
import { listLabels } from "@/app/lib/labels/store";
import { KIND_LABEL, type LabelKind } from "@/app/lib/labels/kinds";
import { can } from "@/app/lib/users/permissions";
import { countOptedOut } from "@/app/lib/members/opt-out";
import { listPeople } from "@/app/lib/people";
import { people as peopleCount } from "../format";
import { AddPerson } from "./AddPerson";
import { PeopleRows } from "./PeopleRows";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

export default async function PeoplePage({

  searchParams
}: {
  searchParams: Promise<{ q?: string; label?: string | string[]; page?: string; stopped?: string }>;
}) {
  const user = await requireUser("people.view");

  const params = await searchParams;
  const query = (params.q ?? "").trim();
  const chosen = (Array.isArray(params.label) ? params.label : params.label ? [params.label] : [])
    .map(Number)
    .filter(Number.isInteger);
  const page = Math.max(Number(params.page) || 1, 1);
  // اللي طلبوا الإيقاف بيضلوا بالقائمة — بس إلهم مشهد لحالهم كمان، لأنّ
  // «مين طلب حذف» سؤال بينسأل لحاله، مش حالة بتندوّر عليها بين ٨ آلاف صف.
  const stoppedOnly = params.stopped === "1";

  // Without people.all a user sees only the members assigned to them, which
  // is how a coach follows her own group and nobody else's.
  const { people, total } = listPeople({
    query,
    labelIds: chosen,
    onlyAssignedTo: can(user, "people.all") ? null : user.id,
    optedOut: stoppedOnly ? true : undefined,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE
  });
  const labels = listLabels().filter((label) => label.memberCount > 0);
  const stoppedCount = countOptedOut();
  const pages = Math.max(Math.ceil(total / PAGE_SIZE), 1);

  const link = (next: { page?: number; label?: number[]; stopped?: boolean }) => {
    const search = new URLSearchParams();
    if (query) search.set("q", query);
    if (next.stopped ?? stoppedOnly) search.set("stopped", "1");
    for (const id of next.label ?? chosen) {
      search.append("label", String(id));
    }
    if ((next.page ?? 1) > 1) search.set("page", String(next.page));
    const suffix = search.toString();
    return suffix ? `/new/people?${suffix}` : "/new/people";
  };

  const toggle = (id: number) =>
    link({ label: chosen.includes(id) ? chosen.filter((item) => item !== id) : [...chosen, id] });

  return (
    <div className="crmPage">
      <header className="crmHead">
        <h1>المنتسبون</h1>
        <p>
          {peopleCount(total)}
          {stoppedOnly ? " طلبوا إيقاف الرسائل" : query || chosen.length ? " ضمن هذا الفلتر" : ""}.
        </p>
        {can(user, "people.edit") && <AddPerson />}
        {can(user, "people.edit") && (
          <Link className="crmBtn quiet" href="/new/people/import">
            استيراد لائحة
          </Link>
        )}
        <Link className={stoppedOnly ? "crmBtn quiet primary" : "crmBtn quiet"} href={link({ page: 1, stopped: !stoppedOnly })}>
          {stoppedOnly ? "رجوع للكل" : `طلبوا إيقاف الرسائل (${stoppedCount})`}
        </Link>
      </header>

      {/* A plain GET form: searching is a link, so it can be shared and gone back to. */}
      <form className="crmCard crmPad crmSearch" method="get">
        <label className="crmField">
          <span>بحث بالاسم أو البلدة أو رقم الهاتف</span>
          <input defaultValue={query} name="q" placeholder="ليلى · عرابة · 0521234567" type="search" />
        </label>
        {chosen.map((id) => (
          <input key={id} name="label" type="hidden" value={id} />
        ))}
        <button className="crmBtn primary" style={{ alignSelf: "flex-end" }} type="submit">
          بحث
        </button>
      </form>

      <section className="crmCard crmPad">
        {(["state", "path", "batch", "coach", "other"] as LabelKind[]).map((kind) => {
          const ofKind = labels.filter((label) => label.kind === kind);
          if (!ofKind.length) {
            return null;
          }
          return (
            <div key={kind} style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--faint)", marginBottom: 7 }}>
                {KIND_LABEL[kind]}
              </div>
              <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
                {ofKind.map((label) => (
                  <Link
                    className={chosen.includes(label.id) ? "crmBtn quiet primary" : "crmBtn quiet"}
                    href={toggle(label.id)}
                    key={label.id}
                  >
                    <bdi>{label.name}</bdi> <span style={{ opacity: 0.65 }}>{label.memberCount}</span>
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
        {chosen.length > 1 && (
          <p className="crmNote">الملصقات المختارة تضيق معاً: النتيجة من يحمل كل واحد منها.</p>
        )}
      </section>

      <PeopleRows canDelete={can(user, "people.delete")} people={people} />

      {pages > 1 && (
        <nav className="crmSearch" style={{ justifyContent: "space-between" }}>
          {page > 1 ? (
            <Link className="crmBtn" href={link({ page: page - 1 })}>
              السابق
            </Link>
          ) : (
            <span />
          )}
          <span className="crmNote">
            صفحة {page} من {pages}
          </span>
          {page < pages ? (
            <Link className="crmBtn" href={link({ page: page + 1 })}>
              التالي
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
