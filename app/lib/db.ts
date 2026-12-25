import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getDataDir } from "./media-store";
import { migrateAppEventTables } from "./afkar-app/schema";
import { migrateJourneyTables } from "./journeys/schema";
import { migrateFormTables, migrateHebrewNameColumns } from "./forms/schema";
import { migrateDeliveryTables } from "./delivery/schema";
import { migrateUserTables } from "./users/schema";
import { migrateLabelColumns } from "./labels/schema";
import {
  migrateBackfillColumn,
  migrateIncomeTables,
  migrateIssuedAtColumn,
  migrateSellerColumn
} from "./income/schema";

export type Member = {
  id: number;
  name: string;
  phone: string;
  notes: string;
  city: string;
  joined: string;
  service: string;
  /** `club` = عضو نادي (كل رقم) · `member` = منتسب (دفع واختار منتَج). */
  stage: "club" | "member";
  hebrewName: string;
  becameMemberAt: string | null;
  /** مش فاضي = الرقم طلب يوقف الرسائل. السجل بيضل، والتسويق بيوقف. */
  optOutAt: string | null;
  optOutSource: string;
  optOutNote: string;
  lastReadMessageId: number | null;
  unreadCount: number;
  groupIds: number[];
  createdAt: string;
};

export type Group = {
  id: number;
  name: string;
  memberCount: number;
  createdAt: string;
};

export type Message = {
  id: number;
  memberId: number;
  direction: "incoming" | "outgoing";
  messageType: "text" | "image" | "video" | "document" | "audio";
  body: string;
  whatsappMessageId: string | null;
  status: "received" | "pending" | "accepted" | "sent" | "delivered" | "read" | "failed";
  error: string | null;
  mediaUrl: string | null;
  mediaMimeType: string | null;
  mediaFilename: string | null;
  /** Where it travelled: WhatsApp, or Afkar's member app (the inbox shows an «آب» label). */
  channel: "whatsapp" | "app";
  createdAt: string;
};

type DbMember = {
  id: number;
  name: string;
  phone: string;
  notes: string;
  city?: string | null;
  joined?: string | null;
  service?: string | null;
  stage?: string | null;
  hebrew_name?: string | null;
  became_member_at?: string | null;
  opt_out_at?: string | null;
  opt_out_source?: string | null;
  opt_out_note?: string | null;
  last_read_message_id?: number | null;
  unread_count?: number;
  created_at: string;
};

type DbMessage = {
  id: number;
  member_id: number;
  direction: "incoming" | "outgoing";
  message_type: Message["messageType"];
  body: string;
  whatsapp_message_id: string | null;
  status: Message["status"];
  error: string | null;
  media_url: string | null;
  media_mime_type: string | null;
  media_filename: string | null;
  channel?: "whatsapp" | "app" | null;
  created_at: string;
};

const globalForDb = globalThis as typeof globalThis & {
  __afkarDb?: DatabaseSync;
};

export function getDb() {
  if (!globalForDb.__afkarDb) {
    const dataDir = getDataDir();
    const db = new DatabaseSync(path.join(dataDir, "app.sqlite"));

    // The database shipped on the rollback journal with no busy timeout, so
    // a single page being read blocked a write — instantly, with no wait.
    // It surfaced the first time something wrote for long enough to collide:
    // the Morning backfill stopped at «database is locked» after 133 rows.
    //
    // WAL lets readers and the one writer work at the same time, and the
    // timeout makes a writer wait its turn instead of failing. Both are
    // written into the file, so they outlive the process that set them.
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA busy_timeout = 5000");

    db.exec(`
      CREATE TABLE IF NOT EXISTS members (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        phone TEXT NOT NULL UNIQUE,
        notes TEXT NOT NULL DEFAULT '',
        city TEXT NOT NULL DEFAULT '',
        joined TEXT NOT NULL DEFAULT '',
        service TEXT NOT NULL DEFAULT '',
        last_read_message_id INTEGER,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        member_id INTEGER NOT NULL,
        direction TEXT NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
        message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'image', 'video', 'document', 'audio')),
        body TEXT NOT NULL,
        whatsapp_message_id TEXT,
        status TEXT NOT NULL CHECK (status IN ('received', 'pending', 'accepted', 'sent', 'delivered', 'read', 'failed')),
        error TEXT,
        media_url TEXT,
        media_mime_type TEXT,
        media_filename TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_messages_member_created
      ON messages(member_id, created_at);
    `);
    migrateMessageStatuses(db);
    migrateMediaColumns(db);
    migrateMemberReadColumn(db);
    migrateMemberProfileColumns(db);
    migrateMemberStage(db);
    migrateGroupTables(db);
    migrateCampaignTables(db);
    migrateDeviceTables(db);
    migrateAudioMessageType(db);
    migrateJourneyTables(db);
    migrateAppEventTables(db);
    migrateDeliveryTables(db);
    migrateSendKeyColumn(db);
    migrateChatChannel(db);
    migrateFormTables(db);
    migrateHebrewNameColumns(db);
    migratePersonFileTables(db);
    migrateUserTables(db);
    migrateLabelColumns(db);
    migrateIncomeTables(db);
    migrateBackfillColumn(db);
    migrateSellerColumn(db);
    migrateIssuedAtColumn(db);
    migrateOptOutColumns(db);
    migrateAppState(db);
    globalForDb.__afkarDb = db;
  }

  return globalForDb.__afkarDb;
}

/**
 * The files that belong to a person rather than to a message: meal plans,
 * test results, before-and-after photos. Kept beside the database on the same
 * volume, so a file survives a redeploy the way a row does.
 */
function migratePersonFileTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS person_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      kind TEXT NOT NULL DEFAULT 'other' CHECK (kind IN ('plan', 'test', 'photo', 'doc', 'other')),
      label TEXT NOT NULL,
      filename TEXT NOT NULL UNIQUE,
      original_name TEXT NOT NULL DEFAULT '',
      mime_type TEXT NOT NULL DEFAULT '',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      uploaded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_person_files_member ON person_files(member_id, uploaded_at);
  `);
}

/**
 * What a send was, as opposed to what one person saw. The body carries each
 * member's own name; this carries the text the send was made from, so the
 * checks that decide who has already been written to keep working. Rows
 * written before this column existed fall back to their body.
 */
function migrateSendKeyColumn(db: DatabaseSync) {
  if (!hasColumn(db, "messages", "send_key")) {
    db.exec("ALTER TABLE messages ADD COLUMN send_key TEXT");
  }
  db.exec("CREATE INDEX IF NOT EXISTS idx_messages_send_key ON messages(send_key)");
}

/**
 * The member app's chat lands in the same inbox as WhatsApp. `channel` says which one carried it (the
 * inbox labels app messages «آب»); `app_message_id` is the message's id in the app, so a resent event
 * finds the row instead of adding it twice. Runs last: the table rebuilds above copy named columns only.
 */
function migrateChatChannel(db: DatabaseSync) {
  if (!hasColumn(db, "messages", "channel")) {
    db.exec("ALTER TABLE messages ADD COLUMN channel TEXT NOT NULL DEFAULT 'whatsapp'");
  }
  if (!hasColumn(db, "messages", "app_message_id")) {
    db.exec("ALTER TABLE messages ADD COLUMN app_message_id TEXT");
  }
  db.exec("CREATE INDEX IF NOT EXISTS idx_messages_app_message_id ON messages(app_message_id)");
}

function migrateMessageStatuses(db: DatabaseSync) {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'messages'").get() as
    | { sql: string }
    | undefined;

  if (!row?.sql || row.sql.includes("'accepted'")) {
    return;
  }

  db.exec(`
    ALTER TABLE messages RENAME TO messages_old;

    CREATE TABLE messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
      body TEXT NOT NULL,
      whatsapp_message_id TEXT,
      status TEXT NOT NULL CHECK (status IN ('received', 'pending', 'accepted', 'sent', 'delivered', 'read', 'failed')),
      error TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    );

    INSERT INTO messages (id, member_id, direction, body, whatsapp_message_id, status, error, created_at)
    SELECT id, member_id, direction, body, whatsapp_message_id, status, error, created_at
    FROM messages_old;

    DROP TABLE messages_old;

    CREATE INDEX IF NOT EXISTS idx_messages_member_created
    ON messages(member_id, created_at);
  `);
}

function mapMember(row: DbMember, groupIds?: number[]): Member {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    notes: row.notes,
    city: row.city ?? "",
    joined: row.joined ?? "",
    service: row.service ?? "",
    stage: (row.stage as "club" | "member") ?? "club",
    hebrewName: row.hebrew_name ?? "",
    optOutAt: row.opt_out_at ?? null,
    optOutSource: row.opt_out_source ?? "",
    optOutNote: row.opt_out_note ?? "",
    becameMemberAt: row.became_member_at ?? null,
    lastReadMessageId: row.last_read_message_id ?? null,
    unreadCount: row.unread_count ?? 0,
    groupIds: groupIds ?? memberGroupIds(row.id),
    createdAt: toIso(row.created_at)
  };
}

function memberGroupIds(memberId: number) {
  const rows = getDb()
    .prepare("SELECT group_id FROM member_groups WHERE member_id = ?")
    .all(memberId) as Array<{ group_id: number }>;
  return rows.map((row) => row.group_id);
}

/**
 * A stored timestamp, as an instant the browser cannot misread.
 *
 * SQLite keeps «2026-10-20 11:12:49» — UTC, with nothing saying so. A
 * browser parses a string in that shape as **local** time, so every hour
 * of the viewer's own offset was silently subtracted: a message that
 * arrived at 14:12 in Jerusalem read 11:12 on the screen. The inbox list
 * and the people list already marked the zone; the messages themselves
 * did not, which is why the thread said «منذ دقيقتين» above a bubble
 * stamped three hours ago.
 */
export function toIso(value: string) {
  return value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
}

function mapMessage(row: DbMessage): Message {
  return {
    id: row.id,
    memberId: row.member_id,
    direction: row.direction,
    messageType: row.message_type ?? "text",
    body: row.body,
    whatsappMessageId: row.whatsapp_message_id,
    status: row.status,
    error: row.error,
    mediaUrl: row.media_url,
    mediaMimeType: row.media_mime_type,
    mediaFilename: row.media_filename,
    channel: row.channel === "app" ? "app" : "whatsapp",
    createdAt: toIso(row.created_at)
  };
}

function hasColumn(db: DatabaseSync, table: string, column: string) {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some((row) => row.name === column);
}

function migrateMediaColumns(db: DatabaseSync) {
  const additions = [
    ["message_type", "TEXT NOT NULL DEFAULT 'text'"],
    ["media_url", "TEXT"],
    ["media_mime_type", "TEXT"],
    ["media_filename", "TEXT"]
  ] as const;

  for (const [column, definition] of additions) {
    if (!hasColumn(db, "messages", column)) {
      db.exec(`ALTER TABLE messages ADD COLUMN ${column} ${definition}`);
    }
  }
}

function migrateMemberReadColumn(db: DatabaseSync) {
  if (!hasColumn(db, "members", "last_read_message_id")) {
    db.exec("ALTER TABLE members ADD COLUMN last_read_message_id INTEGER");
  }
}

function migrateMemberProfileColumns(db: DatabaseSync) {
  for (const column of ["city", "joined", "service"] as const) {
    if (!hasColumn(db, "members", column)) {
      db.exec(`ALTER TABLE members ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
    }
  }
}

/**
 * المرحلة على نفس الصف — مش جدول تاني (قرار وسام 01.11).
 *
 * كل رقم تلفون بيدخل المنظومة هو **عضو نادي** (`club`)، وبيصير **منتسب**
 * (`member`) لما يتحوّل بالبوب-أب. نفس الإنسان ونفس المحادثة ونفس
 * التاريخ — جدولين معناهن نسخ البيانات ومزامنتها، والسؤال «مين هو» بيصير
 * إله جوابين.
 *
 * والاسم العبري جنبه: بينقترح آلياً وبينعدّل بالإيد.
 */
/**
 * طلب إيقاف الرسائل. القانون بيقول لازم يكون في طريق خروج بكل رسالة
 * تسويق، ووسام قرر إنّ الخروج **ما بيمحي** السجل: الرقم بيضل بأعضاء
 * النادي بعلامة «طلب حذف»، لأنّ محو الصف بيمحي معه كل المحادثة
 * والتاريخ، وبيخلّي نفس الرقم يترجّع لحملة جديدة بعد شهر كأنه ما طلب
 * ولا إشي.
 *
 * محطوطة على `members` مش بجدول لحالها بالمقصود: السؤال «هل هاد الرقم
 * طلب يوقف؟» بينسأل عند كل إرسالة، والجوين بيفتح طريق للنسيان.
 */
/** مفاتيح وقيم صغيرة للمجدول: آخر رقم تقرير لكل حملة مثلاً. */
function migrateAppState(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

function migrateOptOutColumns(db: DatabaseSync) {
  if (!hasColumn(db, "members", "opt_out_at")) {
    db.exec("ALTER TABLE members ADD COLUMN opt_out_at TEXT");
    db.exec("CREATE INDEX IF NOT EXISTS idx_members_opt_out ON members(opt_out_at)");
  }
  if (!hasColumn(db, "members", "opt_out_source")) {
    db.exec("ALTER TABLE members ADD COLUMN opt_out_source TEXT NOT NULL DEFAULT ''");
  }
  if (!hasColumn(db, "members", "opt_out_note")) {
    db.exec("ALTER TABLE members ADD COLUMN opt_out_note TEXT NOT NULL DEFAULT ''");
  }
}

function migrateMemberStage(db: DatabaseSync) {
  if (!hasColumn(db, "members", "stage")) {
    db.exec("ALTER TABLE members ADD COLUMN stage TEXT NOT NULL DEFAULT 'club'");
    db.exec("CREATE INDEX IF NOT EXISTS idx_members_stage ON members(stage)");
  }
  if (!hasColumn(db, "members", "hebrew_name")) {
    db.exec("ALTER TABLE members ADD COLUMN hebrew_name TEXT NOT NULL DEFAULT ''");
  }
  if (!hasColumn(db, "members", "became_member_at")) {
    db.exec("ALTER TABLE members ADD COLUMN became_member_at TEXT");
  }
}

function migrateAudioMessageType(db: DatabaseSync) {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'messages'").get() as
    | { sql: string }
    | undefined;

  // Only tables created with a message_type CHECK that predates 'audio' need a rebuild.
  if (!row?.sql || !row.sql.includes("'document'") || row.sql.includes("'audio'")) {
    return;
  }

  db.exec(`
    ALTER TABLE messages RENAME TO messages_audio_old;

    CREATE TABLE messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
      message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'image', 'video', 'document', 'audio')),
      body TEXT NOT NULL,
      whatsapp_message_id TEXT,
      status TEXT NOT NULL CHECK (status IN ('received', 'pending', 'accepted', 'sent', 'delivered', 'read', 'failed')),
      error TEXT,
      media_url TEXT,
      media_mime_type TEXT,
      media_filename TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    );

    INSERT INTO messages (id, member_id, direction, message_type, body, whatsapp_message_id, status, error, media_url, media_mime_type, media_filename, created_at)
    SELECT id, member_id, direction, message_type, body, whatsapp_message_id, status, error, media_url, media_mime_type, media_filename, created_at
    FROM messages_audio_old;

    DROP TABLE messages_audio_old;

    CREATE INDEX IF NOT EXISTS idx_messages_member_created
    ON messages(member_id, created_at);
  `);
}

function migrateDeviceTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL UNIQUE,
      platform TEXT NOT NULL DEFAULT 'unknown',
      label TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

function migrateCampaignTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL CHECK (mode IN ('template', 'text')),
      text TEXT NOT NULL DEFAULT '',
      template_name TEXT,
      template_language TEXT,
      body_params TEXT NOT NULL DEFAULT '[]',
      body_preview TEXT NOT NULL DEFAULT '',
      daily_limit INTEGER NOT NULL DEFAULT 250,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'done')),
      last_run_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS campaign_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id INTEGER NOT NULL,
      sent INTEGER NOT NULL DEFAULT 0,
      failed INTEGER NOT NULL DEFAULT 0,
      remaining INTEGER NOT NULL DEFAULT 0,
      ran_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
    );
  `);

  // Scheduling: hold the first batch until starts_at, then repeat on a cadence.
  if (!hasColumn(db, "campaigns", "starts_at")) {
    db.exec("ALTER TABLE campaigns ADD COLUMN starts_at TEXT");
  }
  // The number a message was actually sent to. Without it there is no way
  // to tell «this failed on her old number, which has since been fixed»
  // from «this failed», and the fix never reaches the message it should
  // have fixed.
  // A step a member is owed: written off when she joined late, and since
  // given back. The send window does not apply to one of these.
  db.exec(`
    CREATE TABLE IF NOT EXISTS journey_owed (
      enrollment_id INTEGER NOT NULL,
      step_id INTEGER NOT NULL,
      PRIMARY KEY (enrollment_id, step_id),
      FOREIGN KEY (enrollment_id) REFERENCES journey_enrollments(id) ON DELETE CASCADE
    );
  `);

  // Where a late joiner's catch-up stands: offered, accepted, declined or
  // finished. One row per enrolment, so she is asked once.
  db.exec(`
    CREATE TABLE IF NOT EXISTS journey_catchup (
      enrollment_id INTEGER PRIMARY KEY,
      state TEXT NOT NULL,
      at TEXT NOT NULL,
      FOREIGN KEY (enrollment_id) REFERENCES journey_enrollments(id) ON DELETE CASCADE
    );
  `);

  if (!hasColumn(db, "messages", "sent_to_phone")) {
    db.exec("ALTER TABLE messages ADD COLUMN sent_to_phone TEXT");
  }

  if (!hasColumn(db, "campaigns", "repeat_mode")) {
    db.exec("ALTER TABLE campaigns ADD COLUMN repeat_mode TEXT NOT NULL DEFAULT 'daily'");
  }
}

function migrateGroupTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS member_groups (
      member_id INTEGER NOT NULL,
      group_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (member_id, group_id),
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
      FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_member_groups_group ON member_groups(group_id);

    /*
     * A link we own, that outlives whatever is behind it.
     *
     * The Clean programme went out to 243 women on 2026-10-15 as
     * «l5k.me/qcuwR_lrRnX» — a landing-page service nobody here has an
     * account on. It stopped serving the file, nothing told us, and we
     * found out when the women started writing. A slug here points at a
     * file we hold: swap the file, the link in every message already sent
     * keeps working.
     */
    CREATE TABLE IF NOT EXISTS public_files (
      slug TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      download_name TEXT NOT NULL DEFAULT '',
      hits INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

export type PublicFile = {
  slug: string;
  filename: string;
  label: string;
  mimeType: string;
  downloadName: string;
  hits: number;
  updatedAt: string;
};

function mapPublicFile(row: Record<string, unknown>): PublicFile {
  return {
    slug: String(row.slug),
    filename: String(row.filename),
    label: String(row.label ?? ""),
    mimeType: String(row.mime_type ?? "application/octet-stream"),
    downloadName: String(row.download_name ?? ""),
    hits: Number(row.hits ?? 0),
    updatedAt: toIso(String(row.updated_at))
  };
}

export function listPublicFiles(): PublicFile[] {
  return (getDb().prepare("SELECT * FROM public_files ORDER BY slug").all() as Array<Record<string, unknown>>).map(
    mapPublicFile
  );
}

export function getPublicFile(slug: string) {
  const row = getDb().prepare("SELECT * FROM public_files WHERE slug = ?").get(slug) as
    | Record<string, unknown>
    | undefined;
  return row ? mapPublicFile(row) : null;
}

/** Point a slug at a file. The slug is the promise; the file behind it may change. */
export function setPublicFile(input: {
  slug: string;
  filename: string;
  label?: string;
  mimeType?: string;
  downloadName?: string;
}) {
  const slug = input.slug.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,48}$/.test(slug)) {
    return { ok: false as const, error: "الاسم المختصر بيكون حروف لاتينية وأرقام وشحطات." };
  }

  getDb()
    .prepare(
      `INSERT INTO public_files (slug, filename, label, mime_type, download_name, updated_at)
       VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT (slug) DO UPDATE SET
         filename = excluded.filename,
         label = excluded.label,
         mime_type = excluded.mime_type,
         download_name = excluded.download_name,
         updated_at = CURRENT_TIMESTAMP`
    )
    .run(
      slug,
      input.filename,
      input.label ?? "",
      input.mimeType ?? "application/octet-stream",
      input.downloadName ?? ""
    );

  return { ok: true as const, file: getPublicFile(slug)! };
}

/** Counted so a dead link shows up as «nobody opened it» before anybody writes in. */
export function countPublicFileHit(slug: string) {
  getDb().prepare("UPDATE public_files SET hits = hits + 1 WHERE slug = ?").run(slug);
}

function memberGroupIdMap() {
  const rows = getDb().prepare("SELECT member_id, group_id FROM member_groups").all() as Array<{
    member_id: number;
    group_id: number;
  }>;
  const map = new Map<number, number[]>();
  for (const row of rows) {
    const list = map.get(row.member_id) ?? [];
    list.push(row.group_id);
    map.set(row.member_id, list);
  }
  return map;
}

export function normalizePhone(phone: string) {
  const trimmed = phone.trim();
  if (!trimmed) {
    return "";
  }

  const digits = trimmed.replace(/[^\d]/g, "");
  if (!digits) {
    return "";
  }

  if (trimmed.startsWith("00")) {
    const internationalDigits = digits.replace(/^00/, "");
    if (!internationalDigits || internationalDigits.startsWith("0")) {
      throw new Error("Use a full international WhatsApp number with country code, for example +972501234567.");
    }

    return `+${internationalDigits}`;
  }

  if (trimmed.startsWith("+")) {
    if (digits.startsWith("0")) {
      throw new Error("Do not include a local leading 0 after '+'. Use country code, for example +972501234567.");
    }

    return `+${digits}`;
  }

  if (digits.startsWith("0")) {
    throw new Error("Use a full international WhatsApp number with country code, for example +972501234567.");
  }

  return `+${digits}`;
}

/**
 * هل الرقم اللي انكتب بخانة التأكيد هو رقم هالصفّ؟
 *
 * 🔴 **انكشف 17.12 بالفحص:** تأكيد الحذف كان بيمرق على `normalizePhone`
 * وهي **بترمي** على `0521234567`. فاللي بيكتب الرقم زي ما الناس
 * بتكتبه كان بياخد **500 بجسم فاضي** والشاشة بتقول «ما زبط الحذف» —
 * بينما الرقم صح. يعني الحذف كان شغّال بصيغة `+972…` وبس، وما في ولا
 * رسالة بتقول ليش.
 *
 * هون المقارنة ما بترمي أبداً: رقم مش مقروء = ما بيطابق، والجواب
 * بيضل «الرقم ما بيطابق» مش انهيار بالخادم.
 */
export function phoneMatches(typed: string, stored: string) {
  try {
    return normalizeImportPhone(typed) === stored;
  } catch {
    return false;
  }
}

export function phoneForWhatsApp(phone: string) {
  return phone.replace(/[^\d]/g, "");
}

// Accepts local formats commonly found in exports: "0526993229", "526993229",
// "972526993229", "+972 52-699-3229" — all normalize to +972...
// Local 056/059 prefixes belong to Palestinian carriers (Ooredoo/Jawwal) → +970.
/**
 * رقم محلي **كامل**: بعد 972 أو 970 لازم تسع خانات.
 *
 * 🔴 **الرقم الناقص بينقلب لرقم كامل الشكل وميت.** `normalizeImportPhone`
 * بتحط `+972` على أي شي ما عرفته، فـ«08482963» (تمان خانات) بتطلع
 * `+9728482963` — بتبيّن رقم صحيح بالشاشة، وميتا بترميه بـ«Something
 * went wrong». صار بكلين 17.1 (25.12): تنتين ما وصلهن رابط الاستمارة
 * (`+9728482963` و`+9725344915`) والشاشة كانت تقول «انبعت».
 *
 * الطول هو كل اللي منفحصه: شركة الاتصالات مش شغلنا، بس «سبع خانات بعد
 * 972» مش رقم بأي حال.
 */
export function localPhoneIsComplete(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("972") || digits.startsWith("970")) {
    return digits.length === 12;
  }
  return true;
}

export function normalizeImportPhone(raw: string) {
  const digits = raw.replace(/[^\d]/g, "");

  if (!digits) {
    return "";
  }

  if (digits.startsWith("972") || digits.startsWith("970")) {
    return `+${digits}`;
  }

  const local =
    digits.startsWith("0") && digits.length >= 9 && digits.length <= 10
      ? digits.slice(1)
      : digits.startsWith("5") && digits.length === 9
        ? digits
        : null;

  if (local) {
    if ((local.startsWith("56") || local.startsWith("59")) && local.length === 9) {
      return `+970${local}`;
    }
    return `+972${local}`;
  }

  return normalizePhone(raw);
}

export function fixPalestinianCountryCodes() {
  const rows = getDb()
    .prepare("SELECT id, phone FROM members WHERE phone LIKE '+97256%' OR phone LIKE '+97259%'")
    .all() as Array<{ id: number; phone: string }>;

  let fixed = 0;
  let conflicts = 0;

  for (const row of rows) {
    const corrected = `+970${row.phone.slice(4)}`;
    const existing = getDb().prepare("SELECT id FROM members WHERE phone = ?").get(corrected) as
      | { id: number }
      | undefined;
    if (existing) {
      conflicts += 1;
      continue;
    }
    getDb().prepare("UPDATE members SET phone = ? WHERE id = ?").run(corrected, row.id);
    fixed += 1;
  }

  return { found: rows.length, fixed, conflicts };
}

export function listMembers() {
  // Ordered by latest activity in the conversation (any direction), newest first.
  const rows = getDb()
    .prepare(
      `SELECT
        members.*,
        (
          SELECT COUNT(*) FROM messages
          WHERE messages.member_id = members.id
            AND messages.direction = 'incoming'
            AND messages.id > COALESCE(members.last_read_message_id, 0)
        ) AS unread_count,
        (
          SELECT MAX(id) FROM messages WHERE messages.member_id = members.id
        ) AS last_message_id
      FROM members
      ORDER BY
        (unread_count > 0) DESC,
        COALESCE(last_message_id, 0) DESC,
        members.created_at DESC`
    )
    .all() as DbMember[];
  const groupMap = memberGroupIdMap();
  return rows.map((row) => mapMember(row, groupMap.get(row.id) ?? []));
}

/**
 * What to put on screen for a contact. Her name when she has one, her
 * number when she does not — never an empty row nobody can click.
 */
export function displayName(member: Pick<Member, "name" | "phone">) {
  const name = (member.name ?? "").trim();
  return name || member.phone || "بلا رقم";
}

export function createMember(input: {
  name: string;
  phone: string;
  notes?: string;
  city?: string;
  joined?: string;
  service?: string;
}) {
  const name = input.name.trim();
  const phone = normalizePhone(input.phone);
  const notes = input.notes?.trim() ?? "";

  // The name is optional, the number is not (Wisam, 2026-10-25). A contact
  // arrives as a number far more often than as a name — from an ad, a
  // forwarded message, a list — and refusing to store her until somebody
  // types a name is how numbers end up in a notebook instead of here. The
  // places that show a name already handle an empty one: «displayName»
  // falls back to the number on screen, and a message addressed to her
  // uses the neutral greeting rather than an empty space.
  if (!phone || phone.length < 8) {
    throw new Error("A valid WhatsApp phone number is required.");
  }

  const result = getDb()
    .prepare("INSERT INTO members (name, phone, notes, city, joined, service) VALUES (?, ?, ?, ?, ?, ?)")
    .run(name, phone, notes, input.city?.trim() ?? "", input.joined?.trim() ?? "", input.service?.trim() ?? "");

  return getMember(Number(result.lastInsertRowid));
}

export type Campaign = {
  id: number;
  groupId: number;
  label: string;
  mode: "template" | "text";
  text: string;
  templateName: string | null;
  templateLanguage: string | null;
  bodyParams: string[];
  bodyPreview: string;
  dailyLimit: number;
  status: "active" | "paused" | "done";
  lastRunAt: string | null;
  startsAt: string | null;
  repeatMode: "once" | "daily" | "weekly" | "now";
  createdAt: string;
};

export type CampaignRun = {
  id: number;
  campaignId: number;
  sent: number;
  failed: number;
  remaining: number;
  ranAt: string;
};

type DbCampaign = {
  id: number;
  group_id: number;
  label: string;
  mode: "template" | "text";
  text: string;
  template_name: string | null;
  template_language: string | null;
  body_params: string;
  body_preview: string;
  daily_limit: number;
  status: Campaign["status"];
  last_run_at: string | null;
  starts_at: string | null;
  repeat_mode: Campaign["repeatMode"] | null;
  created_at: string;
};

function mapCampaign(row: DbCampaign): Campaign {
  let bodyParams: string[] = [];
  try {
    bodyParams = JSON.parse(row.body_params);
  } catch {
    bodyParams = [];
  }
  return {
    id: row.id,
    groupId: row.group_id,
    label: row.label,
    mode: row.mode,
    text: row.text,
    templateName: row.template_name,
    templateLanguage: row.template_language,
    bodyParams,
    bodyPreview: row.body_preview,
    dailyLimit: row.daily_limit,
    status: row.status,
    lastRunAt: row.last_run_at,
    startsAt: row.starts_at,
    repeatMode: row.repeat_mode ?? "daily",
    createdAt: toIso(row.created_at)
  };
}

export function createCampaign(input: {
  groupId: number;
  label: string;
  mode: "template" | "text";
  text?: string;
  templateName?: string | null;
  templateLanguage?: string | null;
  bodyParams?: string[];
  bodyPreview?: string;
  dailyLimit: number;
  startsAt?: string | null;
  repeatMode?: Campaign["repeatMode"];
}) {
  const result = getDb()
    .prepare(
      `INSERT INTO campaigns (group_id, label, mode, text, template_name, template_language, body_params, body_preview, daily_limit, starts_at, repeat_mode)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.groupId,
      input.label,
      input.mode,
      input.text ?? "",
      input.templateName ?? null,
      input.templateLanguage ?? null,
      JSON.stringify(input.bodyParams ?? []),
      input.bodyPreview ?? "",
      input.dailyLimit,
      input.startsAt ?? null,
      input.repeatMode ?? "daily"
    );
  return getCampaign(Number(result.lastInsertRowid));
}

export function getCampaign(id: number) {
  const row = getDb().prepare("SELECT * FROM campaigns WHERE id = ?").get(id) as DbCampaign | undefined;
  return row ? mapCampaign(row) : null;
}

/**
 * صفحة من الحملات — مش كلهن.
 *
 * 🔴 كانت بترجّع الكل. عند أفكار 385 حملة (معظمها سجل مستورد)، وكل وحدة
 * بتنحسب على الشاشة — فطلعت **6 ثواني استعلامات** لفتحة صفحة وحدة.
 * بترجّع 30 والباقي بكبسة.
 */
export function listCampaigns(options: { limit?: number; offset?: number } = {}): Campaign[] {
  const limit = Math.min(Math.max(options.limit ?? 30, 1), 200);
  const offset = Math.max(options.offset ?? 0, 0);
  const rows = getDb()
    .prepare("SELECT * FROM campaigns ORDER BY id DESC LIMIT ? OFFSET ?")
    .all(limit, offset) as DbCampaign[];
  return rows.map(mapCampaign);
}

/**
 * كل حملات مجموعة وحدة — بلا صفحات.
 *
 * ⚠️ الاستيراد بيستعمله عشان يعرف شو مستورد من قبل. لو قرا صفحة بس،
 * بيحسب القديم «غير معروف» وبيعيد إنشاءه — 385 صف بيصيروا مكرّرين.
 */
export function listCampaignsForGroup(groupId: number): Campaign[] {
  const rows = getDb()
    .prepare("SELECT * FROM campaigns WHERE group_id = ? ORDER BY id DESC")
    .all(groupId) as DbCampaign[];
  return rows.map(mapCampaign);
}

export function countCampaigns() {
  return (getDb().prepare("SELECT COUNT(*) AS n FROM campaigns").get() as { n: number }).n;
}

// Due = active, past its start time, and either never run or past its cadence.
// A 'once' campaign is due only until its single batch has run.
export function listRunnableCampaigns(minHoursSinceLastRun: number): Campaign[] {
  const now = new Date().toISOString();
  const dailyCutoff = new Date(Date.now() - minHoursSinceLastRun * 60 * 60 * 1000).toISOString();
  const weeklyCutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const rows = getDb()
    .prepare(
      `SELECT * FROM campaigns
       WHERE status = 'active'
         AND (starts_at IS NULL OR starts_at <= ?)
         AND (
           last_run_at IS NULL
           -- «now» keeps going until the group is done: it is one send
           -- that is too big for one batch, not a repeat.
           OR repeat_mode = 'now'
           OR (repeat_mode = 'daily' AND last_run_at <= ?)
           OR (repeat_mode = 'weekly' AND last_run_at <= ?)
         )`
    )
    .all(now, dailyCutoff, weeklyCutoff) as DbCampaign[];
  return rows.map(mapCampaign);
}

export function updateCampaignStatus(id: number, status: Campaign["status"]) {
  getDb().prepare("UPDATE campaigns SET status = ? WHERE id = ?").run(status, id);
  return getCampaign(id);
}

export function markCampaignRun(id: number) {
  getDb().prepare("UPDATE campaigns SET last_run_at = ? WHERE id = ?").run(new Date().toISOString(), id);
}

export function recordCampaignRun(input: {
  campaignId: number;
  sent: number;
  failed: number;
  remaining: number;
  /** متى صار فعلاً — للاستيراد، لأنّ إرسالة من آب ما بتنحط بتاريخ اليوم. */
  ranAt?: string | null;
}) {
  const db = getDb();
  if (input.ranAt) {
    db.prepare("INSERT INTO campaign_runs (campaign_id, sent, failed, remaining, ran_at) VALUES (?, ?, ?, ?, ?)").run(
      input.campaignId,
      input.sent,
      input.failed,
      input.remaining,
      input.ranAt
    );
    return;
  }
  db.prepare("INSERT INTO campaign_runs (campaign_id, sent, failed, remaining) VALUES (?, ?, ?, ?)").run(
    input.campaignId,
    input.sent,
    input.failed,
    input.remaining
  );
}

/**
 * Everything this number has initiated today, against Meta's daily
 * allowance — which is an allowance for the number, not for one campaign.
 *
 * Counted from the messages themselves and not from campaign runs: runs
 * are read back with a LIMIT, and a send that drains every minute passes
 * that limit within the hour — after which the day's total silently falls
 * and the ceiling stops being a ceiling. Manual sends and journey steps
 * come out of the same allowance too, and they leave no campaign run at
 * all.
 *
 * A refused message never reached anybody, so it does not count.
 */
export function initiatedToday() {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS n FROM messages
        WHERE direction = 'outgoing'
          AND status <> 'failed'
          AND created_at >= date('now')`
    )
    .get() as { n: number };
  return Number(row?.n ?? 0);
}

/**
 * How many times this send has already been refused for one member, so a
 * number that can never receive it is not retried every minute for ever.
 */
export function failedAttempts(sendKey: string, memberId: number) {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS n FROM messages
        WHERE member_id = ? AND direction = 'outgoing'
          AND COALESCE(send_key, body) = ? AND status = 'failed'`
    )
    .get(memberId, sendKey) as { n: number };
  return Number(row?.n ?? 0);
}

export function listCampaignRuns(campaignId: number): CampaignRun[] {
  const rows = getDb()
    .prepare("SELECT * FROM campaign_runs WHERE campaign_id = ? ORDER BY id DESC LIMIT 30")
    .all(campaignId) as Array<{
    id: number;
    campaign_id: number;
    sent: number;
    failed: number;
    remaining: number;
    ran_at: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    campaignId: row.campaign_id,
    sent: row.sent,
    failed: row.failed,
    remaining: row.remaining,
    ranAt: row.ran_at
  }));
}

export function campaignSentTotals(campaignId: number) {
  const row = getDb()
    .prepare("SELECT COALESCE(SUM(sent),0) AS sent, COALESCE(SUM(failed),0) AS failed FROM campaign_runs WHERE campaign_id = ?")
    .get(campaignId) as { sent: number; failed: number };
  return row;
}

export type Device = {
  id: number;
  token: string;
  platform: string;
  label: string;
  enabled: boolean;
  lastSeenAt: string;
  createdAt: string;
};

export function registerDevice(input: { token: string; platform?: string; label?: string }) {
  const token = input.token.trim();
  if (!token) {
    throw new Error("A device token is required.");
  }

  getDb()
    .prepare(
      `INSERT INTO devices (token, platform, label, last_seen_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(token) DO UPDATE SET
         platform = excluded.platform,
         label = CASE WHEN excluded.label != '' THEN excluded.label ELSE devices.label END,
         enabled = 1,
         last_seen_at = CURRENT_TIMESTAMP`
    )
    .run(token, input.platform ?? "unknown", input.label ?? "");
}

export function removeDevice(token: string) {
  getDb().prepare("DELETE FROM devices WHERE token = ?").run(token);
}

export function listActiveDeviceTokens() {
  const rows = getDb()
    .prepare("SELECT token FROM devices WHERE enabled = 1")
    .all() as Array<{ token: string }>;
  return rows.map((row) => row.token);
}

export function listDevices(): Device[] {
  const rows = getDb().prepare("SELECT * FROM devices ORDER BY last_seen_at DESC").all() as Array<{
    id: number;
    token: string;
    platform: string;
    label: string;
    enabled: number;
    last_seen_at: string;
    created_at: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    token: row.token,
    platform: row.platform,
    label: row.label,
    enabled: Boolean(row.enabled),
    lastSeenAt: row.last_seen_at ? toIso(String(row.last_seen_at)) : row.last_seen_at,
    createdAt: toIso(row.created_at)
  }));
}

export function totalUnreadCount() {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS unread
       FROM messages
       INNER JOIN members ON members.id = messages.member_id
       WHERE messages.direction = 'incoming'
         AND messages.id > COALESCE(members.last_read_message_id, 0)`
    )
    .get() as { unread: number };
  return row.unread;
}

export type RecipientStatus = {
  memberId: number;
  name: string;
  phone: string;
  status: Message["status"] | null;
  error: string | null;
  sentAt: string | null;
};

// Per-member delivery state for one campaign body, so the UI can show exactly
// who is still waiting and who failed.
export type GroupSendSummary = {
  body: string;
  recipients: number;
  sent: number;
  failed: number;
  firstAt: string;
  lastAt: string;
};

/**
 * Distinct outgoing bodies that went to several members of a group — used to
 * rebuild campaign rows for manual sends made before they were logged.
 */
export function listGroupSendBodies(groupId: number, minRecipients = 5): GroupSendSummary[] {
  const rows = getDb()
    .prepare(
      `SELECT
         COALESCE(messages.send_key, messages.body) AS body,
         COUNT(DISTINCT messages.member_id) AS recipients,
         SUM(CASE WHEN messages.status = 'failed' THEN 0 ELSE 1 END) AS sent,
         SUM(CASE WHEN messages.status = 'failed' THEN 1 ELSE 0 END) AS failed,
         MIN(messages.created_at) AS first_at,
         MAX(messages.created_at) AS last_at
       FROM messages
       INNER JOIN member_groups ON member_groups.member_id = messages.member_id
       WHERE messages.direction = 'outgoing' AND member_groups.group_id = ? AND messages.body <> ''
       GROUP BY COALESCE(messages.send_key, messages.body)
       HAVING recipients >= ?
       ORDER BY last_at DESC`
    )
    .all(groupId, minRecipients) as Array<{
    body: string;
    recipients: number;
    sent: number;
    failed: number;
    first_at: string;
    last_at: string;
  }>;
  return rows.map((row) => ({
    body: row.body,
    recipients: row.recipients,
    sent: row.sent,
    failed: row.failed,
    firstAt: row.first_at,
    lastAt: row.last_at ? toIso(String(row.last_at)) : row.last_at
  }));
}

export function listCampaignRecipients(groupId: number, body: string): RecipientStatus[] {
  const rows = getDb()
    .prepare(
      `SELECT
         members.id AS member_id,
         members.name,
         members.phone,
         latest.status,
         latest.error,
         latest.created_at
       FROM members
       INNER JOIN member_groups ON member_groups.member_id = members.id
       LEFT JOIN (
         SELECT m.member_id, m.status, m.error, m.created_at
         FROM messages m
         INNER JOIN (
           SELECT member_id, MAX(id) AS id
           FROM messages
           WHERE direction = 'outgoing' AND COALESCE(send_key, body) = ?
           GROUP BY member_id
         ) newest ON newest.id = m.id
       ) latest ON latest.member_id = members.id
       WHERE member_groups.group_id = ?
       ORDER BY members.name COLLATE NOCASE ASC`
    )
    .all(body, groupId) as Array<{
    member_id: number;
    name: string;
    phone: string;
    status: Message["status"] | null;
    error: string | null;
    created_at: string | null;
  }>;

  return rows.map((row) => ({
    memberId: row.member_id,
    name: row.name,
    phone: row.phone,
    status: row.status,
    error: row.error,
    sentAt: row.created_at ? toIso(String(row.created_at)) : row.created_at
  }));
}

/**
 * Who has already had this exact message, so a second bulk send does not
 * send it twice.
 *
 * A failed send is not «already had it». Counting one meant a message that
 * Meta refused could never be sent again: the bulk screen answered «4
 * already got it · 0 sent» over four women who had received nothing at
 * all, and the only way back was to change the text.
 */
export function listMemberIdsWithOutgoingBody(body: string) {
  const rows = getDb()
    .prepare(
      `SELECT DISTINCT member_id FROM messages
        WHERE direction = 'outgoing' AND COALESCE(send_key, body) = ?
          AND status <> 'failed'`
    )
    .all(body) as Array<{ member_id: number }>;
  return new Set(rows.map((row) => row.member_id));
}

export function getMember(id: number) {
  const row = getDb()
    .prepare(
      `SELECT
        members.*,
        COUNT(messages.id) AS unread_count
      FROM members
      LEFT JOIN messages
        ON messages.member_id = members.id
        AND messages.direction = 'incoming'
        AND messages.id > COALESCE(members.last_read_message_id, 0)
      WHERE members.id = ?
      GROUP BY members.id`
    )
    .get(id) as DbMember | undefined;
  return row ? mapMember(row) : null;
}

export function markMemberMessagesRead(memberId: number) {
  const latestIncoming = getDb()
    .prepare("SELECT MAX(id) AS id FROM messages WHERE member_id = ? AND direction = 'incoming'")
    .get(memberId) as { id: number | null } | undefined;

  getDb()
    .prepare("UPDATE members SET last_read_message_id = COALESCE(?, last_read_message_id) WHERE id = ?")
    .run(latestIncoming?.id ?? null, memberId);

  return getMember(memberId);
}

/**
 * Put a conversation back among the unread, from one of her messages.
 *
 * «Unread» is one mark per person, not per message: it is the id of the
 * last one that was read. So marking *this* message unread means moving
 * that mark to just before it — this message and everything after it are
 * unread again, which is what reopening a thread from a given point
 * actually means.
 *
 * The thread then sits with the other unread ones, ordered by when its
 * messages arrived, exactly as if it had just come in — no separate flag,
 * no second sort, nothing that could disagree with the rest of the inbox.
 */
/** The last thing she said, which is what «unread again» means for a thread. */
export function lastIncomingMessageId(memberId: number) {
  const row = getDb()
    .prepare(
      "SELECT id FROM messages WHERE member_id = ? AND direction = 'incoming' ORDER BY created_at DESC, id DESC LIMIT 1"
    )
    .get(memberId) as { id: number } | undefined;
  return row?.id ?? null;
}

export function markMessageUnread(memberId: number, messageId: number) {
  const db = getDb();
  const message = db
    .prepare("SELECT id, member_id, direction FROM messages WHERE id = ?")
    .get(messageId) as { id: number; member_id: number; direction: string } | undefined;

  if (!message || message.member_id !== memberId) {
    return { ok: false as const, error: "هذه الرسالة ليست في هذه المحادثة." };
  }
  if (message.direction !== "incoming") {
    // Ours are not unread; nobody is waiting on a message we sent.
    return { ok: false as const, error: "الرسائل الصادرة لا تُعلَّم كغير مقروءة." };
  }

  // The newest read message strictly before this one — or nothing read at
  // all, which is what the column means by null.
  const before = db
    .prepare(
      `SELECT MAX(id) AS id FROM messages
        WHERE member_id = ? AND direction = 'incoming' AND id < ?`
    )
    .get(memberId, messageId) as { id: number | null };

  db.prepare("UPDATE members SET last_read_message_id = ? WHERE id = ?").run(before.id ?? null, memberId);
  return { ok: true as const, member: getMember(memberId) };
}

export function findOrCreateMemberByPhone(input: { phone: string; profileName?: string }) {
  const phone = normalizePhone(input.phone);
  if (!phone) {
    throw new Error("A valid WhatsApp phone number is required.");
  }

  const existing = getDb().prepare("SELECT * FROM members WHERE phone = ?").get(phone) as DbMember | undefined;

  if (existing) {
    return mapMember(existing);
  }

  const result = getDb()
    .prepare("INSERT INTO members (name, phone, notes) VALUES (?, ?, ?)")
    .run(input.profileName?.trim() || phone, phone, "Created from WhatsApp webhook");

  const member = getMember(Number(result.lastInsertRowid));
  if (!member) {
    throw new Error("Could not create webhook member.");
  }

  return member;
}

export function listMessages(memberId: number) {
  const rows = getDb()
    .prepare("SELECT * FROM messages WHERE member_id = ? ORDER BY created_at ASC, id ASC")
    .all(memberId) as DbMessage[];
  return rows.map(mapMessage);
}

export function createMessage(input: {
  memberId: number;
  direction: Message["direction"];
  messageType?: Message["messageType"];
  body: string;
  whatsappMessageId?: string | null;
  status: Message["status"];
  error?: string | null;
  mediaUrl?: string | null;
  mediaMimeType?: string | null;
  mediaFilename?: string | null;
  /** The text this send was made from, when the body is personalised. */
  sendKey?: string | null;
  channel?: Message["channel"];
  appMessageId?: string | null;
}) {
  const result = getDb()
    .prepare(
      `INSERT INTO messages (member_id, direction, message_type, body, whatsapp_message_id, status, error,
                             media_url, media_mime_type, media_filename, send_key, sent_to_phone, channel, app_message_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.memberId,
      input.direction,
      input.messageType ?? "text",
      input.body,
      input.whatsappMessageId ?? null,
      input.status,
      input.error ?? null,
      input.mediaUrl ?? null,
      input.mediaMimeType ?? null,
      input.mediaFilename ?? null,
      input.sendKey ?? null,
      // Only for what we send: an incoming message came from her number by
      // definition, and recording it would say nothing.
      input.direction === "outgoing" && input.channel !== "app"
        ? ((getDb().prepare("SELECT phone FROM members WHERE id = ?").get(input.memberId) as { phone?: string })?.phone ??
          null)
        : null,
      input.channel ?? "whatsapp",
      input.appMessageId ?? null
    );

  const row = getDb().prepare("SELECT * FROM messages WHERE id = ?").get(Number(result.lastInsertRowid)) as DbMessage;
  return mapMessage(row);
}

export function updateMessageStatus(
  id: number,
  input: { status: Message["status"]; whatsappMessageId?: string | null; error?: string | null }
) {
  getDb()
    .prepare("UPDATE messages SET status = ?, whatsapp_message_id = ?, error = ? WHERE id = ?")
    .run(input.status, input.whatsappMessageId ?? null, input.error ?? null, id);

  const row = getDb().prepare("SELECT * FROM messages WHERE id = ?").get(id) as DbMessage;
  return mapMessage(row);
}

export function listGroups(): Group[] {
  const rows = getDb()
    .prepare(
      `SELECT groups.*, COUNT(member_groups.member_id) AS member_count
       FROM groups
       LEFT JOIN member_groups ON member_groups.group_id = groups.id
       GROUP BY groups.id
       ORDER BY groups.name COLLATE NOCASE ASC`
    )
    .all() as Array<{ id: number; name: string; member_count: number; created_at: string }>;

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    memberCount: row.member_count,
    createdAt: toIso(row.created_at)
  }));
}

export function createGroup(name: string): Group {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error("Group name is required.");
  }

  const existing = getDb().prepare("SELECT id FROM groups WHERE name = ?").get(trimmed) as
    | { id: number }
    | undefined;
  if (existing) {
    throw new Error("A group with this name already exists.");
  }

  const result = getDb().prepare("INSERT INTO groups (name) VALUES (?)").run(trimmed);
  return {
    id: Number(result.lastInsertRowid),
    name: trimmed,
    memberCount: 0,
    createdAt: new Date().toISOString()
  };
}

export function renameGroup(id: number, name: string) {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error("Group name is required.");
  }
  getDb().prepare("UPDATE groups SET name = ? WHERE id = ?").run(trimmed, id);
}

/**
 * شو مربوط بالمجموعة وبيمنع حذفها.
 *
 * 🔴 **المسار والاستمارة مربوطين بالمجموعة بـ`ON DELETE CASCADE`** —
 * وهاد بالسكيما زينة: SQLite ما بتفرضه إلا إذا `PRAGMA foreign_keys`
 * مفتوح. فحذف المجموعة إما بيوخد معه المسار والاستمارة (كاسكيد شغّال)
 * أو بيخلّيهن يأشّروا على مجموعة مش موجودة. الاثنين بيكسروا دفعة شغّالة.
 *
 * فالحذف بينرفض وبينقال **ليش**: «فيها مسار شغّال» معلومة بتنفّذ،
 * و«ما زبط الحذف» لأ.
 */
export function groupBlockers(id: number) {
  const db = getDb();
  const journeys = (
    db.prepare("SELECT COUNT(*) AS n FROM journeys WHERE group_id = ?").get(id) as { n: number }
  ).n;
  const forms = (db.prepare("SELECT COUNT(*) AS n FROM forms WHERE group_id = ?").get(id) as { n: number }).n;
  const campaigns = (
    db.prepare("SELECT COUNT(*) AS n FROM campaigns WHERE group_id = ?").get(id) as { n: number }
  ).n;
  return { journeys, forms, campaigns };
}

export function deleteGroup(id: number) {
  const blockers = groupBlockers(id);
  if (blockers.journeys || blockers.forms || blockers.campaigns) {
    return { ok: false as const, blockers };
  }
  getDb().prepare("DELETE FROM member_groups WHERE group_id = ?").run(id);
  getDb().prepare("DELETE FROM groups WHERE id = ?").run(id);
  return { ok: true as const };
}

export function getGroup(id: number) {
  const row = getDb().prepare("SELECT * FROM groups WHERE id = ?").get(id) as
    | { id: number; name: string; created_at: string }
    | undefined;
  return row ? { id: row.id, name: row.name, createdAt: toIso(row.created_at) } : null;
}

export function addMembersToGroup(groupId: number, memberIds: number[]) {
  const insert = getDb().prepare(
    "INSERT OR IGNORE INTO member_groups (member_id, group_id) VALUES (?, ?)"
  );
  for (const memberId of memberIds) {
    insert.run(memberId, groupId);
  }
}

export function removeMemberFromGroup(groupId: number, memberId: number) {
  getDb().prepare("DELETE FROM member_groups WHERE group_id = ? AND member_id = ?").run(groupId, memberId);
}

/**
 * مين جوّا الملصق.
 *
 * `excludeOptedOut` بينحط من مسارات **الإرسال** بالمقصود مش كافتراضي:
 * «مين جوّا هاد الملصق» سؤال تاني عن «لمين منبعت». ومحطوط على
 * العدّادات كمان — حملة بتعد ٢٠٠ وبتبعت ١٩٠ بترجّعنا لنفس كذبة
 * «٠ من ٠».
 */
export function listGroupMembers(groupId: number, options: { excludeOptedOut?: boolean } = {}): Member[] {
  const rows = getDb()
    .prepare(
      `SELECT members.*, 0 AS unread_count
       FROM members
       INNER JOIN member_groups ON member_groups.member_id = members.id
       WHERE member_groups.group_id = ?
         ${options.excludeOptedOut ? "AND members.opt_out_at IS NULL" : ""}
       ORDER BY members.name COLLATE NOCASE ASC`
    )
    .all(groupId) as DbMember[];
  const groupMap = memberGroupIdMap();
  return rows.map((row) => mapMember(row, groupMap.get(row.id) ?? []));
}

/** Moves a contact to a different number, refusing to collide with an existing one. */
/**
 * The fields Afkar edits by hand on a contact. Notes are the ones that matter
 * most: the registration answers what she was asked, and this is everything
 * learned since.
 */
export function updateMemberProfile(
  memberId: number,
  patch: { name?: string; city?: string; notes?: string; service?: string }
) {
  const member = getMember(memberId);
  if (!member) {
    return null;
  }

  const name = patch.name?.trim();
  getDb()
    .prepare("UPDATE members SET name = ?, city = ?, notes = ?, service = ? WHERE id = ?")
    .run(
      name || member.name,
      patch.city ?? member.city,
      patch.notes ?? member.notes,
      patch.service ?? member.service,
      memberId
    );

  return getMember(memberId);
}

/**
 * Correcting the number on a record.
 *
 * Takes it the way a person writes it — «050-825-4566» — not only the
 * international form: this is the hand-typed path, and refusing a local
 * number here means the correction cannot be made at all.
 */
export function updateMemberPhone(memberId: number, phone: string) {
  const normalized = normalizeImportPhone(phone);
  const existing = getDb().prepare("SELECT id FROM members WHERE phone = ? AND id <> ?").get(normalized, memberId) as
    | { id: number }
    | undefined;
  if (existing) {
    return { ok: false as const, reason: "taken" as const };
  }
  getDb().prepare("UPDATE members SET phone = ? WHERE id = ?").run(normalized, memberId);
  return { ok: true as const, phone: normalized };
}

/**
 * Every table that hangs off a member and is moved on a merge.
 *
 * `member_groups`, `journey_enrollments` and `journey_sends` are handled
 * on their own above: they have rules of their own about what two rows
 * becoming one means. Everything here is a plain re-pointing.
 *
 * A test reads the schema and fails if a table has a member_id and is in
 * neither list — a table added next year must not be left holding rows
 * that point at a record which no longer exists.
 */
const MEMBER_TABLES = ["messages", "followups", "form_submissions", "person_files", "label_refusals", "payments", "afkar_app_events"];

/**
 * Two records, one woman — joined into one.
 *
 * It happens for a plain reason: she registered with a digit wrong, which
 * made a second record, while her real number was already in the list from
 * before. Correcting the phone then cannot work — the number is taken, by
 * her. Three women in the Clean cohort were exactly this, and the first
 * message reached neither record.
 *
 * Everything hanging off the one being dropped is carried across first,
 * and only then is it deleted — her messages, her place in every group,
 * her journeys and what was sent on them, her tasks, her files and her
 * registrations. Nothing is thrown away: the point of merging rather than
 * deleting is that her history is one history.
 *
 * The caller says which to keep. That is a judgement about which number
 * is the real one, and the database has no opinion about it.
 */
export function mergeMembers(keepId: number, dropId: number) {
  if (keepId === dropId) {
    return { ok: false as const, error: "نفس المنتسبة." };
  }

  const keep = getMember(keepId);
  const drop = getMember(dropId);
  if (!keep || !drop) {
    return { ok: false as const, error: "إحدى المنتسبتين غير موجودة." };
  }

  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    // Her journeys first, because a woman enrolled on both records would
    // otherwise break the one-enrolment-per-journey rule. The sends made
    // on the dropped enrolment move onto the kept one, so her history on
    // that path stays whole.
    // A step that failed under the dropped record failed on the dropped
    // record's number — which is the very thing being corrected. Clearing
    // the attempt is what makes the runner see it as due again, so she
    // gets the message she never got, on the number that works.
    db.prepare(
      `DELETE FROM journey_sends
        WHERE state = 'failed'
          AND enrollment_id IN (SELECT id FROM journey_enrollments WHERE member_id = ?)`
    ).run(dropId);

    const mine = db
      .prepare("SELECT id, journey_id FROM journey_enrollments WHERE member_id = ?")
      .all(keepId) as Array<{ id: number; journey_id: number }>;
    const byJourney = new Map(mine.map((row) => [row.journey_id, row.id]));

    for (const row of db
      .prepare("SELECT id, journey_id FROM journey_enrollments WHERE member_id = ?")
      .all(dropId) as Array<{ id: number; journey_id: number }>) {
      const existing = byJourney.get(row.journey_id);
      if (existing) {
        // Already on this path under the kept record: move the sends over
        // and drop the second enrolment. INSERT OR IGNORE on the step, so
        // a step sent on both does not become two.
        db.prepare("UPDATE OR IGNORE journey_sends SET enrollment_id = ? WHERE enrollment_id = ?").run(existing, row.id);
        db.prepare("DELETE FROM journey_sends WHERE enrollment_id = ?").run(row.id);
        db.prepare("DELETE FROM journey_enrollments WHERE id = ?").run(row.id);
      } else {
        db.prepare("UPDATE journey_enrollments SET member_id = ? WHERE id = ?").run(keepId, row.id);
      }
    }

    // Everything else that points at her, by the table's own key. Listed
    // rather than guessed, and a test walks the schema for any table with
    // a member_id that is not here — so a table added later cannot be
    // quietly left behind with rows pointing at a record that is gone.
    for (const table of MEMBER_TABLES) {
      db.prepare(`UPDATE OR IGNORE ${table} SET member_id = ? WHERE member_id = ?`).run(keepId, dropId);
      // Whatever could not move because the kept record already had it —
      // a refusal of the same label, say — belongs to her either way.
      db.prepare(`DELETE FROM ${table} WHERE member_id = ?`).run(dropId);
    }
    // A group both records were in must not become two rows.
    db.prepare("INSERT OR IGNORE INTO member_groups (member_id, group_id) SELECT ?, group_id FROM member_groups WHERE member_id = ?").run(keepId, dropId);
    db.prepare("DELETE FROM member_groups WHERE member_id = ?").run(dropId);

    // What the kept record is missing, the dropped one may have had.
    db.prepare(
      `UPDATE members SET
         name = CASE WHEN TRIM(name) = '' THEN ? ELSE name END,
         city = CASE WHEN TRIM(COALESCE(city, '')) = '' THEN ? ELSE city END,
         notes = CASE WHEN TRIM(COALESCE(notes, '')) = '' THEN ? ELSE notes END
       WHERE id = ?`
    ).run(drop.name, drop.city ?? "", drop.notes ?? "", keepId);

    db.prepare("DELETE FROM members WHERE id = ?").run(dropId);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return { ok: true as const, keep: getMember(keepId)!, dropped: { name: drop.name, phone: drop.phone } };
}

/**
 * Tables whose rows are hers and die with her.
 *
 * `member_groups` is here rather than handled apart: unlike a merge, there
 * is no second record for her place in a group to move to.
 *
 * `afkar_app_events` بتموت معها مش بتتفكّ عنها: حدث «طلبت مساعدة» بيحمل
 * اسمها وتلفونها ونصّ رسالتها بحمولته، فصفّ بلا رقمها بيضل صفّ عنها.
 */
const DELETE_WITH_MEMBER = ["messages", "followups", "label_refusals", "member_groups", "afkar_app_events"];

/**
 * Tables that keep their row and only let go of the person.
 *
 * `payments` are Afkar's books, not the contact's history — they came from
 * Morning and the month's income has to still add up after a delete. The
 * schema says `ON DELETE SET NULL` for exactly this, and that intent is
 * honoured here because the pragma that would enforce it is off.
 *
 * `form_submissions` is the registration she filled: a document of what was
 * answered and when, which outlives the contact record made from it.
 */
const DETACH_FROM_MEMBER = ["payments", "form_submissions"];

/**
 * Handled by the caller, before this runs: a row in `person_files` has bytes
 * on disk behind it, and deleting the row alone would leave her files there
 * with nothing pointing at them.
 */
const DELETED_BY_CALLER = ["person_files"];

/**
 * Removes a contact and everything hanging off her.
 *
 * ⚠️ It used to say this happened "through the foreign keys, which all
 * cascade". They do not: the `foreign_keys` pragma is off, so every cascade
 * declared in the schema is decoration. The deletes below were hand-written
 * and had fallen behind the schema — her files, her label refusals and her
 * payments were all left pointing at a row that no longer existed.
 *
 * The phone has to be passed in and match. An id is a number nobody reads, and
 * this is the one call in the app that destroys a person's whole history: the
 * check costs a caller nothing and makes deleting the wrong contact take more
 * than a typo.
 */
export function deleteMember(memberId: number, confirmPhone: string) {
  const member = getMember(memberId);
  if (!member) {
    return { ok: false as const, error: "Member not found." };
  }

  if (!phoneMatches(confirmPhone, member.phone)) {
    return { ok: false as const, error: "الرقم ما بيطابق رقم هذا المنتسب." };
  }

  const messages = (
    getDb().prepare("SELECT COUNT(*) AS n FROM messages WHERE member_id = ?").get(memberId) as { n: number }
  ).n;

  const db = getDb();
  const payments = (
    db.prepare("SELECT COUNT(*) AS n FROM payments WHERE member_id = ?").get(memberId) as { n: number }
  ).n;

  // All of it or none of it: a half-deleted contact is a row that still
  // answers some queries and not others.
  db.exec("BEGIN");
  try {
    for (const table of DELETE_WITH_MEMBER) {
      db.prepare(`DELETE FROM ${table} WHERE member_id = ?`).run(memberId);
    }
    for (const table of DETACH_FROM_MEMBER) {
      db.prepare(`UPDATE ${table} SET member_id = NULL WHERE member_id = ?`).run(memberId);
    }
    // Keyed by the enrolment, not by her, so it goes first.
    db.prepare(
      "DELETE FROM journey_sends WHERE enrollment_id IN (SELECT id FROM journey_enrollments WHERE member_id = ?)"
    ).run(memberId);
    db.prepare("DELETE FROM journey_enrollments WHERE member_id = ?").run(memberId);
    db.prepare("DELETE FROM members WHERE id = ?").run(memberId);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return { ok: true as const, name: member.name, phone: member.phone, messages, payments };
}

export function findMemberByPhone(phone: string) {
  const normalized = normalizePhone(phone);
  const row = getDb().prepare("SELECT * FROM members WHERE phone = ?").get(normalized) as
    | DbMember
    | undefined;
  return row ? mapMember(row) : null;
}

const STATUS_RANK: Record<Message["status"], number> = {
  received: 0,
  pending: 1,
  accepted: 2,
  sent: 3,
  delivered: 4,
  read: 5,
  failed: 3
};

/** Meta delivers status updates out of order, so a status only ever moves forward. */
export function statusRank(status: Message["status"]) {
  return STATUS_RANK[status];
}

export function updateMessageStatusByWhatsAppId(
  whatsappMessageId: string,
  input: { status: Message["status"]; error?: string | null }
) {
  const existing = getDb()
    .prepare("SELECT * FROM messages WHERE whatsapp_message_id = ?")
    .get(whatsappMessageId) as DbMessage | undefined;

  if (!existing) {
    return null;
  }

  const isFailure = input.status === "failed";
  const alreadyDelivered = existing.status === "delivered" || existing.status === "read";
  const movesForward = statusRank(input.status) > statusRank(existing.status);
  const accepted = isFailure ? !alreadyDelivered : movesForward;

  if (accepted) {
    getDb()
      .prepare("UPDATE messages SET status = ?, error = ? WHERE whatsapp_message_id = ?")
      .run(input.status, input.error ?? null, whatsappMessageId);
  }

  const row = getDb()
    .prepare("SELECT * FROM messages WHERE whatsapp_message_id = ?")
    .get(whatsappMessageId) as DbMessage;
  return mapMessage(row);
}
