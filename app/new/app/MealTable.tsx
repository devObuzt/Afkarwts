import { Fragment, type ReactNode } from "react";
import type { SlotType, Values } from "@/app/lib/afkar-app/nutrition";

export const SLOT_LABEL: Record<SlotType, string> = { protein: "بروتين", carb: "نشويات", veg: "خضار", fat: "دهون", drink: "مشروبات", other: "غير ذلك" };

/** One line of a meal: a main food, or (inside `alternatives`) one of its swaps. */
export type MealRow = {
  key: string; name: ReactNode; qty: ReactNode; portion: ReactNode;
  /** The category shown; `slot` replaces it with a control when the row is being edited. */
  slotType?: SlotType; slot?: ReactNode;
  values: Values | null; auto?: boolean; actions?: ReactNode; alternatives?: MealRow[];
  /** A full-width line under the row — an edit form or a food search. */
  below?: ReactNode;
};

const num = (v: number | undefined) => (v === undefined ? "—" : v);

function Line({ row, alt, columns }: { row: MealRow; alt?: boolean; columns: number }) {
  const v = row.auto ? null : row.values;
  return (
    <>
      <tr className={alt ? "alt" : undefined}>
        <td className="name">{alt && <span aria-hidden="true">↳ </span>}{row.name}</td>
        <td>{row.auto ? <span className="auto">تلقائي</span> : row.qty}</td>
        <td>{row.portion}</td>
        <td>{row.slot ?? (row.slotType ? SLOT_LABEL[row.slotType] : "")}</td>
        <td className="n">{num(v?.kcal)}</td>
        <td className="n">{num(v?.protein)}</td>
        <td className="n">{num(v?.carb)}</td>
        <td className="n">{num(v?.fat)}</td>
        <td className="act">{row.actions}</td>
      </tr>
      {row.below && <tr className="below"><td colSpan={columns}>{row.below}</td></tr>}
    </>
  );
}

/** A meal as a table, the way Afkar's team reads it in AutoFit: one line per food, swaps under it. */
export function MealTable({ rows, empty }: { rows: MealRow[]; empty?: string }) {
  if (rows.length === 0) return empty ? <p className="crmEmpty">{empty}</p> : null;
  return (
    <div className="crmMealTableWrap">
      <table className="crmMealTable">
        <thead>
          <tr>
            <th>الصنف</th><th>الكمية</th><th>الحصة</th><th>الفئة</th>
            <th className="n">سعرات</th><th className="n">بروتين</th><th className="n">نشويات</th><th className="n">دهون</th><th />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Fragment key={row.key}>
              <Line columns={9} row={row} />
              {row.alternatives?.map((a) => <Line alt columns={9} key={a.key} row={a} />)}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
