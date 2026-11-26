import type { ReactNode } from "react";
import { requireUser } from "@/app/lib/users/current";

/** نفس حارس القديم: بينفحص على السيرفر قبل ما ينرسم ولا سطر. */
export default async function Layout({ children }: { children: ReactNode }) {
  await requireUser("people.view");
  return <>{children}</>;
}
