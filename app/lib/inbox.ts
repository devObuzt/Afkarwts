import { getDb } from "./db";

/**
 * The conversation rail.
 *
 * The old inbox loads every member — 3,952 of them — because it was the
 * whole screen and could afford to. Beside a CRM it cannot: this returns
 * the threads that have actually been spoken in, newest first, with the one
 * line of preview the rail shows and nothing else.
 */

export type Thread = {
  memberId: number;
  name: string;
  phone: string;
  unread: number;
  lastAt: string;
  lastBody: string;
  /** What the last message was — a picture has no text to show. */
  lastType: string;
  lastFilename: string;
  lastDirection: "incoming" | "outgoing";
  /** True while a free-text reply is still allowed. Counts WhatsApp only: an app message opens no WhatsApp window. */
  windowOpen: boolean;
  /** She has written from Afkar's app: the conversation carries the «آب» label and can be answered there. */
  hasApp: boolean;
  /** Where the reply goes by default: the channel her last message came from. */
  replyChannel: "whatsapp" | "app";
  /** The lists she is on, drawn on her row. Empty is empty — no placeholder. */
  labels: Array<{ id: number; name: string; colour: string }>;
};

function toIso(value: string) {
  return value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
}

export function listThreads(filter: { query?: string; limit?: number; labelId?: number } = {}) {
  const db = getDb();
  // 40 fills the rail; «حمّلي أكثر» walks up from there. The ceiling is
  // high enough to reach the end of a real inbox and low enough that a
  // bad number cannot ask for every conversation at once.
  const limit = Math.min(Math.max(filter.limit ?? 40, 1), 500);

  const where: string[] = ["last.id IS NOT NULL"];
  const args: Array<string | number> = [];

  // One label at a time: the rail is for working through a list, and the
  // label is which list. Filtering on the membership row rather than on a
  // name means a renamed label keeps its conversations.
  if (filter.labelId) {
    where.push("EXISTS (SELECT 1 FROM member_groups mg WHERE mg.member_id = m.id AND mg.group_id = ?)");
    args.push(filter.labelId);
  }

  const query = (filter.query ?? "").trim();
  if (query) {
    const digits = query.replace(/\D/g, "").replace(/^0+/, "");
    if (digits.length >= 4) {
      where.push("(m.name LIKE ? OR REPLACE(m.phone, '+', '') LIKE ?)");
      args.push(`%${query}%`, `%${digits}%`);
    } else {
      where.push("m.name LIKE ?");
      args.push(`%${query}%`);
    }
  }

  const rows = db
    .prepare(
      `SELECT m.id, m.name, m.phone, last.body, last.direction, last.created_at,
              last.message_type, last.media_filename,
              (SELECT COUNT(*) FROM messages msg
                WHERE msg.member_id = m.id AND msg.direction = 'incoming'
                  AND (m.last_read_message_id IS NULL OR msg.id > m.last_read_message_id)) AS unread,
              (SELECT MAX(created_at) FROM messages msg
                WHERE msg.member_id = m.id AND msg.direction = 'incoming'
                  AND msg.channel <> 'app') AS last_in,
              (SELECT channel FROM messages msg
                WHERE msg.member_id = m.id AND msg.direction = 'incoming'
                ORDER BY created_at DESC, id DESC LIMIT 1) AS last_in_channel,
              EXISTS (SELECT 1 FROM messages msg WHERE msg.member_id = m.id AND msg.channel = 'app') AS has_app
         FROM members m
         LEFT JOIN messages last
           ON last.id = (SELECT id FROM messages WHERE member_id = m.id ORDER BY created_at DESC, id DESC LIMIT 1)
        WHERE ${where.join(" AND ")}
        ORDER BY (unread > 0) DESC, last.created_at DESC
        LIMIT ?`
    )
    .all(...args, limit) as Array<Record<string, string | number | null>>;

  /*
   * The labels for the rows on screen, in one query rather than one per
   * row. A conversation wears the دفعة, the مسار, the حالة — the same
   * lists Afkar keeps in her own WhatsApp — and reading them beside the
   * name is how she knows who she is answering before she opens it.
   */
  const ids = rows.map((row) => Number(row.id));
  const byMember = new Map<number, Array<{ id: number; name: string; colour: string }>>();
  if (ids.length) {
    const marks = ids.map(() => "?").join(", ");
    for (const mark of db
      .prepare(
        `SELECT mg.member_id AS member_id, g.id, g.name, g.colour
           FROM member_groups mg JOIN groups g ON g.id = mg.group_id
          WHERE mg.member_id IN (${marks})
          ORDER BY g.kind, g.name`
      )
      .all(...ids) as Array<{ member_id: number; id: number; name: string; colour: string | null }>) {
      const list = byMember.get(mark.member_id) ?? [];
      list.push({ id: mark.id, name: mark.name, colour: String(mark.colour ?? "") });
      byMember.set(mark.member_id, list);
    }
  }

  const threads: Thread[] = rows.map((row) => {
    const lastIn = row.last_in ? new Date(toIso(String(row.last_in))).getTime() : 0;
    return {
      memberId: Number(row.id),
      name: String(row.name),
      phone: String(row.phone),
      unread: Number(row.unread ?? 0),
      lastAt: toIso(String(row.created_at)),
      lastBody: String(row.body ?? ""),
      lastType: String(row.message_type ?? "text"),
      lastFilename: String(row.media_filename ?? ""),
      lastDirection: (row.direction as "incoming" | "outgoing") ?? "outgoing",
      windowOpen: lastIn > 0 && Date.now() - lastIn < 24 * 60 * 60 * 1000,
      hasApp: Number(row.has_app ?? 0) === 1,
      replyChannel: row.last_in_channel === "app" ? "app" : "whatsapp",
      labels: byMember.get(Number(row.id)) ?? []
    };
  });

  const unreadTotal = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM messages msg
             JOIN members m ON m.id = msg.member_id
            WHERE msg.direction = 'incoming'
              AND (m.last_read_message_id IS NULL OR msg.id > m.last_read_message_id)`
        )
        .get() as { n: number }
    ).n
  );

  // A full page means there is probably another: cheaper than counting
  // every conversation on every poll just to draw one button.
  return { threads, unreadTotal, hasMore: rows.length >= limit };
}
