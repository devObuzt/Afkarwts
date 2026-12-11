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
    -- البلاد اللي وسام حدّد شركتها بإيده، بتسبق جدول المناطق.
    --
    -- 🔑 **المفتاح البلد مش التسجيل.** «عارة لشدوان» حقيقة عن البلد:
    -- بتنطبق على كل اللي سجّلوا منها وعلى كل اللي بدهم يسجّلوا. لو
    -- انحفظ القرار على صفّ واحد، كان لازم ينتكرّر على كل دفعة — وهاد
    -- بالضبط اللي خلّى عشر نساء يوقفوا بدفعة Clean 13.12.
    --
    -- والاسم بينختزن **مسوّى** (normalizeTown) عشان «عاره» و«عارة»
    -- و«عـارة» يكونوا نفس المفتاح.
    CREATE TABLE IF NOT EXISTS town_carriers (
      town TEXT PRIMARY KEY,
      carrier TEXT NOT NULL CHECK (carrier IN ('shad1', 'roadfn')),
      -- الاسم زي ما انكتب أول مرة — للشاشة، عشان المسوّى مش مقروء.
      label TEXT NOT NULL DEFAULT '',
      -- مين قرّر. القرار بيوجّه شحنات، فالصفّ لحاله ما بيكفي: «ليش
      -- عارة صارت رود فينيتي؟» بدّها اسم، والسجل بيعطي الوقت والاسم.
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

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

  addColumn(db, "status", "TEXT NOT NULL DEFAULT ''");
  addColumn(db, "status_note", "TEXT NOT NULL DEFAULT ''");
  addColumn(db, "status_at", "TEXT NOT NULL DEFAULT ''");
  // 🔑 حاجز الترتيب. الحالات بتوصل **مش بالترتيب** — شدوان بتقولها
  // نصّاً بدليلها، ونفس الإشي صار معنا على ميتا (وصلت «delivered»
  // قبل «sent»). فبلا الحاجز، إشعار قديم متأخّر بيرجّع الشحنة
  // لحالة سابقة وبتبيّن «بالطريق» بعد ما انسلّمت.
  addColumn(db, "status_seq", "INTEGER NOT NULL DEFAULT 0");
  // 🔴 `CREATE TABLE IF NOT EXISTS` ما بيضيف عمود لجدول موجود —
  // و`town_carriers` انبنى على الإنتاج بنشرة قبل هاي، فبلا هالسطر
  // كل كتابة عليه بترمي «no column named updated_by».
  addColumn(db, "updated_by", "TEXT NOT NULL DEFAULT ''", "town_carriers");

  db.exec(`
    -- بيغطّي الناجح و«ما منعرف»: الاتنين بيقفلوا إعادة الإرسال.
    --
    -- 🔴 **والبيئة جزء من المفتاح.** بلاها، إرسال تجريبي بيقفل الإرسال
    -- الحقيقي لنفس الدفعة **للأبد**: المعرّف ثابت لكل منتسبة
    -- (afkar-<استمارة>-<تسجيل>)، فلو انبعتت على المفتاح التجريبي
    -- وبعدين بدّلنا للحقيقي، الفهرس بيرفضها وبتبيّن «انبعتت من قبل»
    -- وولا صندوق بيطلع. وهاد بينكشف يوم التوصيل مش قبله.
    CREATE UNIQUE INDEX IF NOT EXISTS idx_delivery_open_once_env
      ON delivery_sends(provider, env, order_id) WHERE state <> 'failed';

    CREATE INDEX IF NOT EXISTS idx_delivery_form ON delivery_sends(form_id, provider, state);

    -- الإشعارات اللي وصلت، خام.
    --
    -- 🔑 **UNIQUE(provider, event_key) هو كل الحماية من التكرار.**
    -- الشركتين بتبعتوا at-least-once: شدوان بتعيد لـ8 مرات على
    -- ساعات، ورود فينيتي **بلا حد نهائي للمحاولات** (كل 5 ثم 10 ثم
    -- 15… لـ60 دقيقة). فنفس الإشعار بيوصل أكتر من مرة، ولازم
    -- التاني يرد نجاح بلا ما يعمل إشي — وإلا بيضلوا يعيدوا للأبد.
    CREATE TABLE IF NOT EXISTS delivery_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL CHECK (provider IN ('shad1', 'roadfn')),
      event_key TEXT NOT NULL,
      event_type TEXT NOT NULL DEFAULT '',
      order_id TEXT NOT NULL DEFAULT '',
      remote_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      seq INTEGER NOT NULL DEFAULT 0,
      -- انطبّقت على الشحنة، أو انوصلت ومرقت (قديمة بالترتيب / ما
      -- لقينا شحنتها). الخام بيضل محفوظ بالحالتين.
      applied INTEGER NOT NULL DEFAULT 0,
      skipped_why TEXT NOT NULL DEFAULT '',
      payload TEXT NOT NULL DEFAULT '',
      received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (provider, event_key)
    );

    CREATE INDEX IF NOT EXISTS idx_delivery_events_order ON delivery_events(provider, order_id);
  `);

  // الفهارس القديمة بينشالوا بعد ما ينزل الجديد: الأول كان بيغطّي
  // `sent` وبس (فـ«ما منعرف» بتمرق)، والتاني كان بلا بيئة (فالتجريبي
  // بيقفل الحقيقي).
  db.exec("DROP INDEX IF EXISTS idx_delivery_sent_once");
  db.exec("DROP INDEX IF EXISTS idx_delivery_open_once");
}

/** عمود بينضاف لما يكون ناقص — تشغيله مرتين ما بيضرّ. */
function addColumn(db: DatabaseSync, name: string, definition: string, table = "delivery_sends") {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (columns.some((column) => column.name === name)) {
    return;
  }
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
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
    DROP INDEX IF EXISTS idx_delivery_open_once_env;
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
