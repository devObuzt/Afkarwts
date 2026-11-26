import { InboxClient } from "@/app/InboxClient";
import { requireUser } from "@/app/lib/users/current";

/**
 * الداشبورد القديم — شبكة أمان، مش الواجهة.
 *
 * النيو هي المنظومة (قرار وسام): الدخول بينزل على `/new`، والجذر
 * و`/journeys` و`/leads` و`/templates` بيحوّلوا عليها. وهاد المحل
 * بيخلّي القديم **موجود ومقصود** بدل ما يكون متاح بالغلط: رابط واحد
 * بالمنيو، لو احتجناه.
 *
 * ⚠️ **ما بينبنى عليه إشي جديد.** كل ميزة كانت هون انتقلت للنيو
 * (سبع ميزات، 26.11) — فأي تعديل هون بيصير ميزة بمحل ما حدا بيشوفه.
 */
export default async function OldDashboard() {
  await requireUser("people.view");
  return <InboxClient />;
}
