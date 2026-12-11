import type { DatabaseSync } from "node:sqlite";

/**
 * Journeys live in their own tables beside campaigns. Nothing here alters an
 * existing table, so the migration is safe to run against a production copy.
 */
function addColumnIfMissing(db: DatabaseSync, table: string, column: string, definition: string) {
  const has = (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).some(
    (row) => row.name === column
  );
  if (!has) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function migrateJourneyTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS journey_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      sms_text TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      archived_at TEXT
    );

    CREATE TABLE IF NOT EXISTS journey_steps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      template_id INTEGER NOT NULL,
      week INTEGER NOT NULL,
      weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
      send_time TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      free_text TEXT NOT NULL DEFAULT '',
      template_name TEXT NOT NULL,
      template_language TEXT NOT NULL DEFAULT 'ar',
      body_params TEXT NOT NULL DEFAULT '[]',
      template_preview TEXT NOT NULL DEFAULT '',
      sms_text TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      archived_at TEXT,
      FOREIGN KEY (template_id) REFERENCES journey_templates(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS journeys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      template_id INTEGER NOT NULL,
      group_id INTEGER NOT NULL,
      anchor_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'done')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      activated_at TEXT,
      FOREIGN KEY (template_id) REFERENCES journey_templates(id) ON DELETE CASCADE,
      FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS journey_enrollments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      journey_id INTEGER NOT NULL,
      member_id INTEGER NOT NULL,
      state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'stopped', 'completed', 'removed')),
      stop_reason TEXT,
      stopped_at TEXT,
      enrolled_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (journey_id, member_id),
      FOREIGN KEY (journey_id) REFERENCES journeys(id) ON DELETE CASCADE,
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS journey_sends (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      enrollment_id INTEGER NOT NULL,
      step_id INTEGER NOT NULL,
      channel TEXT,
      message_id INTEGER,
      state TEXT NOT NULL CHECK (state IN ('pending', 'sent', 'failed', 'deferred', 'missed', 'skipped')),
      error TEXT,
      attempted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (enrollment_id, step_id),
      FOREIGN KEY (enrollment_id) REFERENCES journey_enrollments(id) ON DELETE CASCADE,
      FOREIGN KEY (step_id) REFERENCES journey_steps(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS followups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      enrollment_id INTEGER,
      kind TEXT NOT NULL CHECK (kind IN ('sms', 'manual')),
      reason TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL CHECK (state IN ('queued', 'sent', 'failed', 'open', 'done')),
      body TEXT NOT NULL DEFAULT '',
      provider_ref TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      resolved_at TEXT,
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
      FOREIGN KEY (enrollment_id) REFERENCES journey_enrollments(id) ON DELETE SET NULL
    );

    -- A nickname we keep for a Meta template, so a list of near-identical
    -- names is readable. It is ours alone and never sent to Meta.
    CREATE TABLE IF NOT EXISTS template_aliases (
      template_name TEXT PRIMARY KEY,
      alias TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS template_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS template_group_items (
      group_id INTEGER NOT NULL,
      template_name TEXT NOT NULL,
      PRIMARY KEY (group_id, template_name),
      FOREIGN KEY (group_id) REFERENCES template_groups(id) ON DELETE CASCADE
    );

    /*
     * رابط استمارة الدفعة اللي انبعت لمنتسبة — مرة وحدة ولا مرة.
     *
     * 🔑 **صفّ لكل انضمام، مش علامة على المنتسبة.** نفس الإنسان بيقدر
     * يدخل دفعتين كلين بسنة، وكل دفعة إلها استمارتها. والمفتاح على
     * enrollment_id عشان الإرسال ما بيتكرّر ولا بيُنسى، ولو انحذفت
     * الدفعة بينحذف معها.
     */
    CREATE TABLE IF NOT EXISTS journey_form_sends (
      enrollment_id INTEGER PRIMARY KEY,
      form_id INTEGER NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('sent', 'failed')),
      message_id INTEGER,
      error TEXT,
      attempted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (enrollment_id) REFERENCES journey_enrollments(id) ON DELETE CASCADE
    );

    /*
     * اللي الطقم اختاره لمنتسبة انضمّت متأخّرة — **قرار، مش قائمة.**
     *
     * 🔑 **بتشتغل لما يكون فيها صفوف للانتساب وبس.** owedBacklog
     * بتعدّ أي خطوة مش مبعوتة كفجوة، فلو كان غياب الصفوف معناه «ممنوع»
     * كان كل انتساب قديم بيوقف تعويضه. وجود صفوف = في قرار، وبس
     * ساعتها بينحصر التعويض باللي picked = 1.
     */
    CREATE TABLE IF NOT EXISTS journey_catchup_picks (
      enrollment_id INTEGER NOT NULL,
      step_id INTEGER NOT NULL,
      /*
       * 🔴 **الصفّ بينكتب للمعلّم وللمشلوح.** لو كان بينكتب للمعلّم
       * وبس، «ولا إشي» كانت بتعطي جدول فاضي — واللي بيقرا ما بيقدر
       * يفرق بين «قرّر ما حدا» وبين «ما قرّر حدا لسّه»، فبتنفتح كل
       * الخطوات من جديد والقرار بيضيع بصمت.
       */
      picked INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (enrollment_id, step_id),
      FOREIGN KEY (enrollment_id) REFERENCES journey_enrollments(id) ON DELETE CASCADE,
      FOREIGN KEY (step_id) REFERENCES journey_steps(id) ON DELETE CASCADE
    );

    /*
     * «ما تبعتلها رابط الاستمارة» — قرار الطقم وقت الإضافة.
     *
     * جدول لحاله مش حالة جوّا journey_form_sends، لأنّ حالاتها
     * ('sent','failed') بـCHECK — وتوسيعها بسكويلايت بدّها إعادة بناء
     * الجدول على قاعدة الإنتاج. والصفّ هون بيقول الحقيقة: ما انبعت
     * **بقرار**، مش فشل.
     */
    CREATE TABLE IF NOT EXISTS journey_form_skips (
      enrollment_id INTEGER PRIMARY KEY,
      at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (enrollment_id) REFERENCES journey_enrollments(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_journey_sends_enrollment ON journey_sends(enrollment_id);
    CREATE INDEX IF NOT EXISTS idx_enrollments_journey_state ON journey_enrollments(journey_id, state);
    CREATE INDEX IF NOT EXISTS idx_followups_state ON followups(kind, state);
  `);

  // Added after the first release: the SMS a step falls back to, and which step
  // a follow-up belongs to.
  addColumnIfMissing(db, "journey_steps", "sms_text", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "journey_steps", "sms_uses_free_text", "INTEGER NOT NULL DEFAULT 0");
  // When someone was last put back on the path by hand, so the silence rule
  // can tell "never answered" from "we decided to try again".
  addColumnIfMissing(db, "journey_enrollments", "resumed_at", "TEXT");
  addColumnIfMissing(db, "template_aliases", "frozen_at", "TEXT");
  // قاعدة وسام 10.11: كل قالب MARKETING بياخد سطر إيقاف **افتراضياً**،
  // وإلغاؤه قرار بينكتب. الافتراضي 1 عشان القالب الجديد يدخل القاعدة
  // لحاله — ولو كان الافتراضي 0 كانت القاعدة بتعتمد على إنّ حدا يتذكّر.
  addColumnIfMissing(db, "template_aliases", "opt_out_line", "INTEGER NOT NULL DEFAULT 1");
  addColumnIfMissing(db, "followups", "step_id", "INTEGER");

  /*
   * أي تمبلت هو «مسار كلين» — عشان زر «افتحي مسار كلين» ما يحتاج رقم
   * مكتوب بالكود.
   *
   * 🔑 **الدور بينحفظ، مش بينتخمّن من الاسم.** عندنا ستة تمبلتات
   * أسماؤها فيها «clean» («Testing Clean» · «clean Path» · «مسار كلين
   * - الرسائل» …)، فمطابقة الاسم بتوقع على المؤرشف أو التجريبي.
   */
  addColumnIfMissing(db, "journey_templates", "role", "TEXT NOT NULL DEFAULT ''");

  /*
   * دفعة كلين انفتحت بالزر: `kind = 'clean'` + استمارتها.
   *
   * 🔑 **النوع هو اللي بيحدّد مين بياخد رابط الاستمارة أوتوماتيكياً.**
   * بلاه، أي إضافة لمجموعة مسار قديم (كلين 15.11 — 142 منتسبة عبّوا
   * استمارتهن خلص) كانت بتبعتلهن رابط من جديد.
   */
  addColumnIfMissing(db, "journeys", "kind", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "journeys", "form_id", "INTEGER");

  // أول تشغيل: التمبلت اللي آخر دفعة اشتغلت عليه هو مسار كلين. بينصير
  // مرة وحدة — إذا في دور محفوظ خلص، قرار حدا، وما منلمسه.
  const hasRole = (
    db.prepare("SELECT COUNT(*) AS n FROM journey_templates WHERE role <> ''").get() as { n: number }
  ).n;
  if (!hasRole) {
    const latest = db
      .prepare("SELECT template_id FROM journeys ORDER BY id DESC LIMIT 1")
      .get() as { template_id: number } | undefined;
    if (latest) {
      db.prepare("UPDATE journey_templates SET role = 'clean' WHERE id = ?").run(latest.template_id);
    }
  }
}
