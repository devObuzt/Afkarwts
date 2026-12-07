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
 * ## تلات حالات، مش حالتين
 *
 * - `sent` — انعملت، ومعنا معرّفها عندهم.
 * - `unknown` — **ما منعرف.** الطلب انقطع أو ردّوا 5xx على شركة ما
 *   إلها حماية تكرار: الشحنة ممكن تكون انعملت والرد ضاع.
 * - `failed` — **أكيد ما انعملت.** رفض تحقّق، أو بلد بلا منطقة
 *   عندهم، أو شركة بتتعرّف على التكرار فإعادة الإرسال آمنة أصلاً.
 *
 * 🔑 **والفهرس بيغطّي `sent` و`unknown` — بيفتح على `failed` وبس.**
 * هاي النقطة اللي كانت غلط بأول نسخة: كل فشل كان بينكتب `failed`،
 * فمهلة عند رود فينيتي كانت **بتفتح** إعادة الإرسال — يعني بالضبط
 * الصندوقين اللي السجل موجود يمنعهن. «ما منعرف» لازم تقفل زي «انعملت»،
 * وفكّها بدّه إنسان يفحص بالـ`Barcode` عندهم.
 */
export function migrateDeliveryTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS delivery_sends (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      form_id INTEGER NOT NULL,
      submission_id INTEGER NOT NULL,
      provider TEXT NOT NULL CHECK (provider IN ('shad1', 'roadfn')),
      order_id TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('sent', 'unknown', 'failed')),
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
  `);

  widenDeliveryStates(db);

  db.exec(`
    -- بيغطّي الناجح و«ما منعرف»: الاتنين بيقفلوا إعادة الإرسال.
    CREATE UNIQUE INDEX IF NOT EXISTS idx_delivery_open_once
      ON delivery_sends(provider, order_id) WHERE state <> 'failed';

    CREATE INDEX IF NOT EXISTS idx_delivery_form ON delivery_sends(form_id, provider, state);
  `);

  // الفهرس القديم كان بيغطّي `sent` وبس — فوجوده معناه إنّ «ما منعرف»
  // بتمرق. بينشال بعد ما ينزل الجديد.
  db.exec("DROP INDEX IF EXISTS idx_delivery_sent_once");
}

/**
 * SQLite ما بتوسّع CHECK — فالجدول بينبنى من جديد لما تكون حالة
 * `unknown` ناقصة من تعريفه، وسطوره بتنتنقل معه. بينقرا التعريف
 * المحفوظ مش رقم نسخة، فتشغيله مرتين ما بيضرّ.
 */
function widenDeliveryStates(db: DatabaseSync) {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'delivery_sends'")
    .get() as { sql: string } | undefined;

  if (!row || row.sql.includes("'unknown'")) {
    return;
  }

  db.exec(`
    DROP INDEX IF EXISTS idx_delivery_sent_once;
    DROP INDEX IF EXISTS idx_delivery_open_once;
    DROP INDEX IF EXISTS idx_delivery_form;

    ALTER TABLE delivery_sends RENAME TO delivery_sends_old;

    CREATE TABLE delivery_sends (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      form_id INTEGER NOT NULL,
      submission_id INTEGER NOT NULL,
      provider TEXT NOT NULL CHECK (provider IN ('shad1', 'roadfn')),
      order_id TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('sent', 'unknown', 'failed')),
      remote_id TEXT NOT NULL DEFAULT '',
      tracking TEXT NOT NULL DEFAULT '',
      payload TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      env TEXT NOT NULL DEFAULT '',
      sent_by INTEGER,
      sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    INSERT INTO delivery_sends
      (id, form_id, submission_id, provider, order_id, state, remote_id, tracking, payload, error, env, sent_by, sent_at)
      SELECT id, form_id, submission_id, provider, order_id, state, remote_id, tracking, payload, error, env, sent_by, sent_at
        FROM delivery_sends_old;

    DROP TABLE delivery_sends_old;
  `);
}
