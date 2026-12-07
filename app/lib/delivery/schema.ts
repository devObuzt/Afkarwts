import type { DatabaseSync } from "node:sqlite";

/**
 * سجلّ الطلبيات المبعوتة لشركات التوصيل.
 *
 * 🔴 **هاد السجل هو الحارس، مش ترف توثيقي.** شدوان بتتعرّف على التكرار
 * لحالها: نفس `order_id` بترجّع نفس الطلبية و`duplicate: true` (انفحص
 * فعلياً 07.12.2026 — نفس الـ`package_id` بالمرتين). **رود فينيتي ما
 * إلها أي حماية من التكرار** — `CreateShipmentConfirm` بتولّد شحنة
 * جديدة كل مرة تنستدعى، وبلا سجل عندنا الكبسة مرتين = صندوقين لنفس
 * المرأة وفاتورة مضاعفة.
 *
 * فالفحص قبل كل إرسال بيصير **محلياً**: إذا في سطر ناجح لنفس
 * (الشركة، الطلبية) ما بتنبعت، ولا بتوصل الشبكة أصلاً.
 *
 * 🔑 **والفهرس جزئي بالمقصود** — فريد على الناجح وبس. سطر فاشل لازم
 * يضل مسموح ينعاد: فهرس فريد على كل السطور بيقفل إعادة المحاولة بعد
 * أول فشل عابر، وساعتها المرأة بتضل بلا صندوق لأن الشبكة تعثّرت مرة.
 */
export function migrateDeliveryTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS delivery_sends (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      form_id INTEGER NOT NULL,
      submission_id INTEGER NOT NULL,
      provider TEXT NOT NULL CHECK (provider IN ('shad1', 'roadfn')),
      order_id TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('sent', 'failed')),
      -- معرّف الشحنة عند الشركة: هو اللي بينفتح عليه أي استفسار بعدين.
      remote_id TEXT NOT NULL DEFAULT '',
      tracking TEXT NOT NULL DEFAULT '',
      -- الحمولة اللي انبعتت فعلاً، عشان «شو بعتنا؟» يكون إلها جواب
      -- بعد شهر. بلا أجوبة طبية — الطلبية ما فيها ولا سؤال طبي.
      payload TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      env TEXT NOT NULL DEFAULT '',
      sent_by INTEGER,
      sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_delivery_sent_once
      ON delivery_sends(provider, order_id) WHERE state = 'sent';

    CREATE INDEX IF NOT EXISTS idx_delivery_form ON delivery_sends(form_id, provider, state);
  `);
}
