import { permanentRedirect } from "next/navigation";

/**
 * الإنبوكس القديم انتقل للنيو.
 *
 * 🔑 **الجذر هو محل الهبوط بعد تسجيل الدخول** (وبالـmiddleware كمان)،
 * فالتحويل من هون هو اللي بيخلّي النيو هي المنظومة فعلياً — مش صفحة
 * جانبية حدا لازم يعرف رابطها.
 *
 * التحويل مش حذف: كود `InboxClient` محفوظ بـgit، والحذف خطوة لحالها
 * بعد ما يثبت إنّ النيو ماشية.
 */
export default function MovedPage() {
  permanentRedirect("/new");
}
