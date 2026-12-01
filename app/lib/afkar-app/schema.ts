import type { DatabaseSync } from "node:sqlite";

/**
 * جدول أحداث التطبيق الواصلة.
 *
 * 🔑 **بملف لحاله بلا أي استيراد من `db.ts`** — `db.ts` بينادي المهاجرة وقت
 * ما يفتح القاعدة، فلو كانت جوّا `inbound.ts` (وهو بيستورد `getDb`) تصير
 * دورة استيراد: الوحدة بتنفّذ وهي نص محمّلة وبتوقع بالإقلاع.
 *
 * `member_id` بيقبل الفراغ بالمقصود: حدث «دخول أول مرة» بيحمل رقم التطبيق
 * بس، فما منقدر نربطه بمنتسبة — ومع هيك بينسجّل، لأنّ حدث وصل وما لقينا له
 * صاحب هو معلومة بحد ذاتها.
 */
export function migrateAppEventTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS afkar_app_events (
      event_id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      member_id INTEGER,
      occurred_at TEXT NOT NULL DEFAULT '',
      payload TEXT NOT NULL DEFAULT '',
      outcome TEXT NOT NULL DEFAULT '',
      received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_afkar_app_events_type ON afkar_app_events(type);
    CREATE INDEX IF NOT EXISTS idx_afkar_app_events_member ON afkar_app_events(member_id);
  `);
}
