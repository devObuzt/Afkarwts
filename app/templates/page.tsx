import { permanentRedirect } from "next/navigation";

/**
 * الشاشة القديمة انتقلت للنيو.
 *
 * 🔑 **تحويل، مش حذف.** الروابط اللي انعطت والبوكماركات بتضل تشتغل،
 * وكود الشاشة القديمة محفوظ بـgit لو طلع إشي ناقص. الحذف خطوة لحالها
 * بعد ما يثبت إنّ النيو ماشية — تحويل وحذف بنفس الكبسة معناه ما في
 * لوين نرجع.
 */
export default function MovedPage() {
  permanentRedirect("/new/templates");
}
