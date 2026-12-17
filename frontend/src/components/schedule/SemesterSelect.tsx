import {
  SEMESTER_TERMS,
  getSemesterYearOptions,
  type SemesterTerm,
} from "@/types/schedule";
import { cn } from "@/lib/utils";

interface SemesterSelectProps {
  term: SemesterTerm;
  startYear: number;
  onTermChange: (term: SemesterTerm) => void;
  onStartYearChange: (year: number) => void;
  size?: "sm" | "md";
}

export function SemesterSelect({
  term,
  startYear,
  onTermChange,
  onStartYearChange,
  size = "sm",
}: SemesterSelectProps) {
  const yearOptions = getSemesterYearOptions(startYear);
  const selectClass = cn(
    "rounded-lg border border-input bg-card text-foreground outline-none focus-visible:border-ring dark:bg-muted/40",
    size === "md"
      ? "h-10 px-3 text-sm focus-visible:ring-[3px] focus-visible:ring-ring/30"
      : "h-9 px-2.5 text-xs focus-visible:ring-2 focus-visible:ring-ring/30",
  );

  return (
    <div className="flex gap-2">
      <select
        aria-label="Học kỳ"
        value={term}
        onChange={(e) => onTermChange(e.target.value as SemesterTerm)}
        className={selectClass}
      >
        {SEMESTER_TERMS.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
      <select
        aria-label="Năm học"
        value={startYear}
        onChange={(e) => onStartYearChange(Number(e.target.value))}
        className={cn(selectClass, "flex-1")}
      >
        {yearOptions.map((y) => (
          <option key={y} value={y}>
            {y}-{y + 1}
          </option>
        ))}
      </select>
    </div>
  );
}
