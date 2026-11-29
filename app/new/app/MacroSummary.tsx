import { macroSplit } from "@/app/lib/afkar-app/meal-math";
import type { Goals, Values } from "@/app/lib/afkar-app/nutrition";

const PARTS = [
  { key: "protein", label: "بروتين", color: "var(--forest)" },
  { key: "carb", label: "نشويات", color: "var(--sage)" },
  { key: "fat", label: "دهون", color: "var(--clay)" },
] as const;

function Pie({ split }: { split: { protein: number; carb: number; fat: number } }) {
  const r = 15.915; // circumference 100: a percent is a length
  let at = 25; // start at twelve o'clock
  return (
    <svg aria-hidden="true" className="crmPie" viewBox="0 0 42 42">
      <circle cx="21" cy="21" fill="none" r={r} stroke="var(--line)" strokeWidth="7" />
      {PARTS.map((p) => {
        const share = split[p.key];
        const offset = at;
        at = (at - share + 100) % 100;
        return share > 0 ? <circle cx="21" cy="21" fill="none" key={p.key} r={r} stroke={p.color} strokeDasharray={`${share} ${100 - share}`} strokeDashoffset={offset} strokeWidth="7" /> : null;
      })}
    </svg>
  );
}

/** A meal's or a day's four totals, against goals when there are any, and how the calories split. */
export function MacroSummary({ totals, goals, title }: { totals: Values; goals?: Goals | null; title: string }) {
  const split = macroSplit(totals);
  const cell = (label: string, value: number, goal?: number, unit = "") => (
    <div className="crmMacroCell">
      <span>{label}</span>
      <strong><bdi dir="ltr">{value}{goal ? ` / ${goal}` : ""}</bdi>{unit}</strong>
    </div>
  );
  return (
    <div className="crmMacro">
      <div className="crmMacroCells">
        <span className="crmMacroTitle">{title}</span>
        {cell("سعرات", totals.kcal, goals?.kcal)}
        {cell("بروتين", totals.protein, goals?.protein, " غ")}
        {cell("نشويات", totals.carb, goals?.carb, " غ")}
        {cell("دهون", totals.fat, goals?.fat, " غ")}
      </div>
      {split && (
        <div className="crmMacroPie">
          <Pie split={split} />
          <ul>
            {PARTS.map((p) => <li key={p.key}><i style={{ background: p.color }} />{p.label} <bdi dir="ltr">{split[p.key]}%</bdi></li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
