import { getDb } from "../db";
import { isNoteKey, NOTE_COLUMNS, type NoteKey } from "./note-columns";

export { isNoteKey, NOTE_COLUMNS, type NoteKey };

/** Every note on a form's registrations, as {submissionId: {key: value}}. */
export function notesForForm(formId: number) {
  const rows = getDb()
    .prepare(
      `SELECT n.submission_id, n.key, n.value
         FROM submission_notes n
         JOIN form_submissions s ON s.id = n.submission_id
        WHERE s.form_id = ?`
    )
    .all(formId) as Array<{ submission_id: number; key: string; value: string }>;

  const bySubmission = new Map<number, Record<string, string>>();
  for (const row of rows) {
    const held = bySubmission.get(row.submission_id) ?? {};
    held[row.key] = row.value;
    bySubmission.set(row.submission_id, held);
  }
  return bySubmission;
}

/**
 * Write one note. An empty value deletes the row rather than storing a
 * blank: «never filled in» and «cleared» read the same on the table, and
 * keeping both would only make the count of what is filled in a lie.
 */
export function setNote(submissionId: number, key: string, value: string) {
  if (!isNoteKey(key)) {
    return { ok: false as const, error: "عمود غير معروف." };
  }

  const db = getDb();
  const exists = db.prepare("SELECT id FROM form_submissions WHERE id = ?").get(submissionId);
  if (!exists) {
    return { ok: false as const, error: "هذا التسجيل غير موجود." };
  }

  const text = value.trim();
  if (!text) {
    db.prepare("DELETE FROM submission_notes WHERE submission_id = ? AND key = ?").run(submissionId, key);
    return { ok: true as const, value: "" };
  }

  db.prepare(
    `INSERT INTO submission_notes (submission_id, key, value, updated_at)
          VALUES (?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT (submission_id, key)
       DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
  ).run(submissionId, key, text);
  return { ok: true as const, value: text };
}

/**
 * بتعلّم أعمدة تقرير الاستمارات لحالها ساعة ما ينختار المنتَج
 * (طلب وسام 17.12: «باللحظة اللي بنضيف منتسب ونعلم شيبر أو أوشن،
 * تحت شيبر يكون نعم وتحت أوشن يكون نعم»).
 *
 * 🔑 **على استمارة وحدة، مش على كل استمارات المنتسبة.** وحدة بتسجّل
 * بدفعة بعد دفعة، وتعليم كل صفوفها بيكتب «نعم» بتقارير دفعات انتهت
 * من زمان — وهاد تزوير بأثر رجعي مش تعبئة. الترتيب:
 *   ١. استمارة **دفعتها** إذا بنعرف المجموعة (`forms.group_id`)،
 *   ٢. وإلا آخر استمارة غير مرفوضة.
 *
 * 🔒 **وما بتدعس على خط إيد.** الخانة اللي فيها إشي مكتوب بتضل زي ما
 * هي: ممكن تكون أفكار كتبت «لأ — ما بدها» بوعي، والتحويل ما بيعرف
 * هالقرار. التعبئة الآلية بتعبّي الفاضي وبس، وبترجّع شو عبّت فعلاً
 * عشان الشاشة تقدر تقول للمستخدم.
 */
export function markNotesForMember(
  memberId: number,
  keys: readonly NoteKey[],
  groupId?: number | null
): string[] {
  if (!keys.length) {
    return [];
  }

  const db = getDb();
  const submission = (groupId
    ? db
        .prepare(
          `SELECT s.id
             FROM form_submissions s
             JOIN forms f ON f.id = s.form_id
            WHERE s.member_id = ? AND s.state <> 'rejected' AND f.group_id = ?
            ORDER BY s.submitted_at DESC, s.id DESC
            LIMIT 1`
        )
        .get(memberId, groupId)
    : undefined) as { id: number } | undefined;

  const target =
    submission ??
    ((db
      .prepare(
        `SELECT id FROM form_submissions
          WHERE member_id = ? AND state <> 'rejected'
          ORDER BY submitted_at DESC, id DESC
          LIMIT 1`
      )
      .get(memberId) as { id: number } | undefined) ?? null);

  // ما سجّلت باستمارة أصلاً — منتسبة انضافت بالإيد. ولا إشي ينتعلّم،
  // وهاد مش فشل بيلغي التحويل.
  if (!target) {
    return [];
  }

  const marked: string[] = [];
  for (const key of keys) {
    const held = db
      .prepare("SELECT value FROM submission_notes WHERE submission_id = ? AND key = ?")
      .get(target.id, key) as { value: string } | undefined;
    if (held && held.value.trim()) {
      continue;
    }
    const done = setNote(target.id, key, "نعم");
    if (done.ok) {
      marked.push(NOTE_COLUMNS.find((column) => column.key === key)?.label ?? key);
    }
  }
  return marked;
}
