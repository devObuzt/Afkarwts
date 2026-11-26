"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/*
 * 🔑 كل الروابط تحت `/old`.
 *
 * الصفحات القديمة انتقلت لهون، والمسارات القديمة (`/` و`/journeys` …)
 * صارت تحوّل على النيو — فرابط على `/journeys` من جوّا القديم بيرمي
 * اللي بيكبسه برّا القديم كلّه. و«رجوع للجديد» آخر واحد عشان يكون
 * الطريق للخارج واضح.
 */
const PAGES = [
  { href: "/old", label: "Inbox" },
  { href: "/old/journeys", label: "Journeys" },
  { href: "/old/templates", label: "Templates" },
  { href: "/old/leads", label: "Leads" },
  { href: "/new", label: "← الجديد" }
];

/**
 * One menu for the pages behind the login. The public registration form does
 * not carry it — whoever opens that link has nothing else here to reach.
 */
export function AdminNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Sections" className="adminNav">
      {PAGES.map((page) => {
        const current = page.href === "/old" ? pathname === "/old" : pathname.startsWith(page.href);
        return (
          <Link aria-current={current ? "page" : undefined} className={current ? "current" : ""} href={page.href} key={page.href}>
            {page.label}
          </Link>
        );
      })}
    </nav>
  );
}
