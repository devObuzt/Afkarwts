import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * The report table is built from four separate lists — the colgroup, the
 * header cells, the body cells and the widths — and nothing ties them
 * together. Twice now an edit landed in one and not the others, and the
 * table shipped with every answer under the wrong heading: the headers
 * said «التاريخ» while the cell held a name.
 *
 * These read the source, which is the only place the four can be compared
 * without a browser.
 */
const SOURCE = readFileSync(new URL("../app/new/forms/[id]/report/page.tsx", import.meta.url), "utf8");
const CSS = readFileSync(new URL("../app/new/crm.css", import.meta.url), "utf8");

test("every column drawn in the header is drawn in the body too", () => {
  // The mark column is conditional, so the heading, the cell and the
  // width it is paid for with must all hang off the same flag.
  assert.equal((SOURCE.match(/\{markColumn && <th className="colActions">/g) ?? []).length, 1, "the mark heading");
  assert.equal((SOURCE.match(/\{markColumn && \(/g) ?? []).length, 1, "and its cell — a heading with no cell shifts every answer");
  assert.equal((SOURCE.match(/markColumn \? \[`\$\{markWidth\}%`\]/g) ?? []).length, 1, "and its width in the colgroup");
  // One number for the width, used by the colgroup and by the share it is
  // paid for with. Two literals drifted apart once already.
  assert.equal((SOURCE.match(/markColumn \? markWidth : 0/g) ?? []).length, 1, "and the same number pays for it");
  // One column, two jobs: the duplicate mark, or the way back out of
  // «المرفوضة». A second column would have to be paid for out of the
  // same 100%, and nothing here would notice it was not.
  assert.ok(
    /const markHeading = viewingRejected \? "إرجاع" : canDelete \? "إجراءات" : "تكرار"/.test(SOURCE),
    "the heading says which job the column is doing"
  );

  // The Hebrew pair: two headings, and two cells on each of the two paths
  // (printing renders plain, the screen renders the editor).
  // العنوانين صاروا كبسة ترتيب لمين إلو صلاحية، ونص عادي لغيره —
  // فالمرساة صارت اسم العمود مرة وحدة، مش شكل الـ`th`.
  assert.equal((SOURCE.match(/الاسم بالعبرية/g) ?? []).length, 2, "one Hebrew-name heading, in both branches");
  assert.equal((SOURCE.match(/"البلدة"/g) ?? []).length, 2, "one town column, in Hebrew — in both branches");
  assert.equal((SOURCE.match(/<SortHead/g) ?? []).length, 4, "الاسم · الاسم بالعبرية · البلدة · شركة التوصيل");
  // The Arabic name stands beside the Hebrew one, pinned, so the two can
  // be read against each other — with no town between them.
  assert.equal((SOURCE.match(/className="colName"/g) ?? []).length, 1, "the name heading");
  assert.ok(/answerCell\(row, grid\.nameColumn, "colName"\)/.test(SOURCE), "and its cell, pinned the same");
  assert.equal((SOURCE.match(/<HebrewCell/g) ?? []).length, 2, "name and city, on screen");
  assert.equal((SOURCE.match(/className="heCell">\{row\.hebrew\./g) ?? []).length, 2, "and when printing");
});

test("a component imported into the report is actually rendered", () => {
  // `DuplicateMark` sat imported and unrendered through a deploy.
  for (const component of ["DuplicateMark", "RestoreMark", "DeleteMark", "SearchBox", "HebrewCell", "EditableCell"]) {
    assert.ok(
      new RegExp(`<${component}[\\s/>]`).test(SOURCE),
      `${component} is imported but never rendered — the header it belongs to has no cell`
    );
  }
});

test("the widths account for every column the table draws", async () => {
  const { columnWidths } = await import("@/app/lib/forms/report");

  // Two Hebrew columns are always drawn and one mark column sometimes,
  // none of which columnWidths knows about — and the Arabic town column is
  // dropped, taking its share of the row with it. The page has to put that
  // share back: this test used to divide by a flat 100 and passed while
  // production shipped a colgroup of 95%.
  const widths = columnWidths({ columns: ["أ", "ب", "ج"], rows: [{ cells: ["1", "22", "333"] }] });
  const num = (w: string) => Number(w.replace("%", ""));

  // Every column the table might drop, including dropping none.
  for (const dropped of [null, 0, 1, 2] as Array<number | null>) {
    const shown = widths.slice(2).map((_, index) => index).filter((index) => index !== dropped);
    // No mark column, the narrow one (duplicates only), and the wide one
    // (with delete) — each has to land on 100.
    for (const [mark, extra] of [[0, 18], [6, 24], [10, 28]] as Array<[number, number]>) {
      const keptTotal = num(widths[0]) + num(widths[1]) + shown.reduce((sum, i) => sum + num(widths[i + 2]), 0);
      const scale = (100 - extra) / keptTotal;
      const shrink = (w: string) => Math.round(num(w) * scale * 100) / 100;
      const laid = [
        shrink(widths[0]),
        ...(mark ? [mark] : []),
        shrink(widths[1]),
        9,
        9,
        ...shown.map((i) => shrink(widths[i + 2]))
      ];
      const total = laid.reduce((sum, value) => sum + value, 0);
      assert.ok(
        Math.abs(total - 100) < 0.5,
        `dropping ${dropped === null ? "nothing" : `column ${dropped}`}${mark ? " with" : " without"} the mark: ${total}%`
      );
      assert.equal(laid.length, shown.length + (mark ? 5 : 4), "one width per column drawn");
    }
  }

  // And the page divides by what it keeps, not by a flat 100.
  assert.ok(
    /const scale = \(100 - extra\) \/ \(keptTotal \|\| 1\)/.test(SOURCE),
    "the page scales against the widths it actually draws"
  );
});

test("the pinned columns are pinned in the header and the body alike", () => {
  // A cell pinned in one and not the other slides out from under its own
  // heading the moment the table scrolls.
  for (const column of ["colIndex", "colActions", "colDate"]) {
    assert.equal(
      (SOURCE.match(new RegExp(`className="${column}"`, "g")) ?? []).length,
      2,
      `${column}: one heading and one cell`
    );
  }
  // The name cell is built by the shared answer renderer, so it takes the
  // class as an argument rather than writing it out.
  assert.equal((SOURCE.match(/className="colName"/g) ?? []).length, 1, "colName: the heading");
  assert.ok(/answerCell\(row, grid\.nameColumn, "colName"\)/.test(SOURCE), "colName: and the cell");
  // Their offsets are told to them, because the controls column comes and
  // goes and the two after it cannot work out where they start.
  assert.ok(/--offDate/.test(SOURCE) && /--offName/.test(SOURCE), "the offsets are passed to the table");
  assert.ok(/\{ \.\.\.pinned, width: tableWidth \}/.test(SOURCE), "and the table carries them, with its own width");
});

test("Afkar's own columns follow the phone, in the header and the body", () => {
  // One list of slots drives both, so a note column cannot appear in the
  // headings without its cell — the failure that shipped twice.
  // Four: the printed widths, the screen widths, the headings, the cells.
  // Print is a share of the sheet and the screen is pixels, so they are
  // two expressions of one order — and they still have to agree on it.
  assert.equal((SOURCE.match(/rest\.map\(\(slot\)/g) ?? []).length, 4, "widths, headings and cells walk the same list");
  assert.equal((SOURCE.match(/"answer" in slot/g) ?? []).length, 2, "the two width lists: fixed share or measured");
  assert.equal((SOURCE.match(/"note" in slot/g) ?? []).length, 2, "the heading and the cell know a note");
  assert.ok(/if \(index === afterPhone\)/.test(SOURCE), "they are placed after the phone");
  assert.ok(/noteKey=\{slot\.note\.key\}/.test(SOURCE), "and each cell saves to its own column");
});

test("the cells come in the order their headings do", () => {
  // The counts matched while the mark sat after the date instead of
  // before it, so every value still read under the wrong heading. Order
  // is the half the count cannot see.
  //
  // Each anchor is something only that cell contains. «row.hebrew.name»
  // was not: the delete control takes it as a prop from the actions cell,
  // which made the name look as though it came before the date.
  const head = SOURCE.slice(SOURCE.indexOf("<thead>"), SOURCE.indexOf("</thead>"));
  const body = SOURCE.slice(SOURCE.indexOf("<tbody>"));

  const headOrder = [
    head.indexOf('className="colIndex"'),
    head.indexOf('className="colActions"'),
    head.indexOf('className="colDate"'),
    head.indexOf('className="colName"'),
    head.indexOf("الاسم بالعبرية"),
    head.indexOf('by="city"'),
    head.indexOf("rest.map(")
  ];
  const bodyOrder = [
    body.indexOf('className="colIndex"'),
    body.indexOf('className="colActions"'),
    body.indexOf('className="colDate"'),
    body.indexOf('answerCell(row, grid.nameColumn, "colName")'),
    body.indexOf('field="name"'),
    body.indexOf('field="city"'),
    body.indexOf("rest.map(")
  ];
  // Printing renders the same two columns plainly; they have to agree.
  const printOrder = [
    body.indexOf('className="heCell">{row.hebrew.name'),
    body.indexOf('className="heCell">{row.hebrew.city')
  ];

  assert.ok(headOrder.every((at) => at >= 0), `every heading is there — ${JSON.stringify(headOrder)}`);
  assert.ok(bodyOrder.every((at) => at >= 0), `and every cell — ${JSON.stringify(bodyOrder)}`);
  assert.ok(printOrder.every((at) => at >= 0), "and the printed pair");

  const rising = (list: number[]) => list.every((at, i) => i === 0 || at > list[i - 1]);
  assert.ok(rising(headOrder), "headings in order");
  assert.ok(rising(bodyOrder), `cells out of order — ${JSON.stringify(bodyOrder)}`);
  assert.ok(rising(printOrder), "the printed Hebrew pair is name then town");
});

test("the headings, the cells and the widths all follow one list", () => {
  // They used to be three independent maps over grid.columns, and the
  // Arabic town column could be dropped from one and not the others.
  const uses = (SOURCE.match(/rest\.map\(/g) ?? []).length;
  assert.equal(uses, 4, `headings, cells and both sets of widths — found ${uses} maps over «rest»`);
  assert.ok(
    /index !== grid\.cityColumn && index !== grid\.nameColumn/.test(SOURCE),
    "and the town and the name are taken out of the answers deliberately"
  );
});

test("the screen is told pixels and the sheet is told shares", () => {
  // Percentages on screen were a hint the browser dropped: asking for a
  // narrower date column changed nothing, because `table-layout` was auto
  // and every column came out as wide as its widest cell. Pixels are
  // obeyed — and they are what a drag handle can change.
  assert.ok(/const laidOut = printing/.test(SOURCE), "the two are decided on the server, not guessed in CSS");
  assert.ok(/table-layout: fixed/.test(CSS), "and the table is told to obey its colgroup");
  // A fixed layout with no width of its own goes back to measuring cells.
  assert.ok(/const tableWidth = printing \? undefined/.test(SOURCE), "the screen table carries its own total");
});

test("the delete dialog is drawn outside the table", () => {
  // Inside a pinned cell it is inside that cell's stacking context: the
  // overlay covered the screen but the other pinned cells painted over
  // the dialog, as a white block of rows.
  const DIALOG = readFileSync(new URL("../app/new/forms/[id]/report/DeleteMark.tsx", import.meta.url), "utf8");
  assert.ok(/createPortal\(/.test(DIALOG), "it goes through a portal");
  assert.ok(/document\.body\s*\)/.test(DIALOG), "onto the body");
  assert.ok(/mounted &&/.test(DIALOG), "and only once the browser has one");
});

test("🔑 «شركة التوصيل» بتلزق بالبلدة — تلات مرات بنفس الترتيب", () => {
  // جوابه مشتقّ من البلد وبس، فالعين لازم تشوف الاتنين سوا. ولو
  // انحطّ بمكان والعرض بمكان تاني، كل القيم بتزحل تحت العنوان الغلط
  // — لهيك التلاتة بينتفحصوا مع بعض: العرض، العنوان، الخانة.
  const width = SOURCE.indexOf("...(showCarrier ? [`${PX.note}px`] : []),");
  const head = SOURCE.indexOf("{showCarrier && (");
  const cell = SOURCE.indexOf("<CarrierCell");
  assert.ok(width > 0 && head > 0 && cell > 0, "العرض والعنوان والخانة كلهن موجودين");

  // كل وحدة بتيجي بعد البلدة اللي تخصّها مباشرةً.
  assert.ok(width > SOURCE.indexOf("`${PX.hebrewCity}px`"), "العرض بعد عرض البلدة");
  assert.ok(head > SOURCE.indexOf('label="البلدة"'), "العنوان بعد عنوان البلدة");
  assert.ok(cell > SOURCE.indexOf('field="city"'), "والخانة بعد خانة البلدة");
  // وقبل أعمدة الملاحظات، مش مركونة معهن بالآخر.
  assert.ok(head < SOURCE.indexOf("rest.map((slot)", head), "وقبل باقي الأعمدة");

  // 🔴 بتنشال من الطباعة — وعرضها بينشال معها. حذف العمود بلا حذف
  // عرضه بيخلّي الـcolgroup أطول من الصفّ.
  assert.ok(/const showCarrier = !printing;/.test(SOURCE), "ما بتنطبع");
  assert.ok(
    /\(NOTE_COLUMNS\.length \+ \(showCarrier \? 1 : 0\)\) \* noteWidth/.test(SOURCE),
    "وحسبة العرض بتتبع نفس الشرط"
  );
});
