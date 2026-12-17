import { useMemo } from "react";
import { CalendarClock, MapPin } from "lucide-react";
import {
  DAYS_OF_WEEK,
  UIT_PERIODS,
  addDaysToDateStr,
  formatDateDMY,
  formatDateShortDM,
  getDayOfWeekFromDate,
  getTodayDateStr,
  isEntryActiveOnDate,
  type FreeSlotsResponse,
  type ScheduleEntry,
  type ScheduleOverride,
} from "@/types/schedule";
import { cn } from "@/lib/utils";

interface ScheduleGridProps {
  entries: ScheduleEntry[];
  overrides: ScheduleOverride[];
  viewMode: "semester" | "week";
  weekStart: string;
  freeSlots: FreeSlotsResponse | null;
  onEmptyCellClick: (dayOfWeek: number, period: number) => void;
  onSelectEntry: (entry: ScheduleEntry) => void;
  onSelectUnmatchedOverride?: (override: ScheduleOverride) => void;
}

const ROW_HEIGHT = 60;
const GRID_HEIGHT = UIT_PERIODS.length * ROW_HEIGHT;

const COURSE_PALETTES = [
  {
    card: "bg-blue-50/95 border-blue-200 text-blue-950 hover:bg-blue-100/90 dark:bg-blue-950/60 dark:border-blue-800/80 dark:text-blue-100 dark:hover:bg-blue-900/65",
    accent: "bg-blue-500",
    sub: "text-blue-800/80 dark:text-blue-200/80",
  },
  {
    card: "bg-teal-50/95 border-teal-200 text-teal-950 hover:bg-teal-100/90 dark:bg-teal-950/60 dark:border-teal-800/80 dark:text-teal-100 dark:hover:bg-teal-900/65",
    accent: "bg-teal-500",
    sub: "text-teal-800/80 dark:text-teal-200/80",
  },
  {
    card: "bg-indigo-50/95 border-indigo-200 text-indigo-950 hover:bg-indigo-100/90 dark:bg-indigo-950/60 dark:border-indigo-800/80 dark:text-indigo-100 dark:hover:bg-indigo-900/65",
    accent: "bg-indigo-500",
    sub: "text-indigo-800/80 dark:text-indigo-200/80",
  },
  {
    card: "bg-violet-50/95 border-violet-200 text-violet-950 hover:bg-violet-100/90 dark:bg-violet-950/60 dark:border-violet-800/80 dark:text-violet-100 dark:hover:bg-violet-900/65",
    accent: "bg-violet-500",
    sub: "text-violet-800/80 dark:text-violet-200/80",
  },
  {
    card: "bg-sky-50/95 border-sky-200 text-sky-950 hover:bg-sky-100/90 dark:bg-sky-950/60 dark:border-sky-800/80 dark:text-sky-100 dark:hover:bg-sky-900/65",
    accent: "bg-sky-500",
    sub: "text-sky-800/80 dark:text-sky-200/80",
  },
  {
    card: "bg-rose-50/95 border-rose-200 text-rose-950 hover:bg-rose-100/90 dark:bg-rose-950/60 dark:border-rose-800/80 dark:text-rose-100 dark:hover:bg-rose-900/65",
    accent: "bg-rose-500",
    sub: "text-rose-800/80 dark:text-rose-200/80",
  },
  {
    card: "bg-cyan-50/95 border-cyan-200 text-cyan-950 hover:bg-cyan-100/90 dark:bg-cyan-950/60 dark:border-cyan-800/80 dark:text-cyan-100 dark:hover:bg-cyan-900/65",
    accent: "bg-cyan-500",
    sub: "text-cyan-800/80 dark:text-cyan-200/80",
  },
  {
    card: "bg-fuchsia-50/95 border-fuchsia-200 text-fuchsia-950 hover:bg-fuchsia-100/90 dark:bg-fuchsia-950/60 dark:border-fuchsia-800/80 dark:text-fuchsia-100 dark:hover:bg-fuchsia-900/65",
    accent: "bg-fuchsia-500",
    sub: "text-fuchsia-800/80 dark:text-fuchsia-200/80",
  },
] as const;

const hashCoursePalette = (courseCode: string) => {
  let hash = 0;
  for (let i = 0; i < courseCode.length; i++) {
    hash = (hash * 31 + courseCode.charCodeAt(i)) >>> 0;
  }
  return COURSE_PALETTES[hash % COURSE_PALETTES.length];
};

type GridBlock =
  | {
      kind: "entry";
      id: string;
      entry: ScheduleEntry;
      startPeriod: number;
      endPeriod: number;
      cancelled: boolean;
      cancelReason?: string;
      upcomingOverrideCount: number;
    }
  | {
      kind: "makeup";
      id: string;
      override: ScheduleOverride;
      startPeriod: number;
      endPeriod: number;
    };

interface PositionedBlock {
  block: GridBlock;
  col: number;
  totalCols: number;
}

const layoutDayBlocks = (blocks: GridBlock[]): PositionedBlock[] => {
  if (blocks.length === 0) return [];
  const sorted = [...blocks].sort(
    (a, b) =>
      a.startPeriod - b.startPeriod ||
      b.endPeriod - b.startPeriod - (a.endPeriod - a.startPeriod),
  );

  const clusters: GridBlock[][] = [];
  let current: GridBlock[] = [];
  let clusterEnd = -1;

  for (const b of sorted) {
    if (current.length === 0 || b.startPeriod <= clusterEnd) {
      current.push(b);
      clusterEnd = Math.max(clusterEnd, b.endPeriod);
    } else {
      clusters.push(current);
      current = [b];
      clusterEnd = b.endPeriod;
    }
  }
  if (current.length > 0) clusters.push(current);

  const positioned: PositionedBlock[] = [];
  for (const cluster of clusters) {
    const colEnds: number[] = [];
    const assigned: { block: GridBlock; col: number }[] = [];
    for (const block of cluster) {
      let col = colEnds.findIndex((end) => end < block.startPeriod);
      if (col === -1) {
        col = colEnds.length;
        colEnds.push(block.endPeriod);
      } else {
        colEnds[col] = block.endPeriod;
      }
      assigned.push({ block, col });
    }
    const totalCols = colEnds.length;
    for (const item of assigned) {
      positioned.push({ ...item, totalCols });
    }
  }

  return positioned;
};

const formatDateRangeCompact = (
  startDate: string | null,
  endDate: string | null,
): string | null => {
  if (startDate && endDate) {
    return `${formatDateShortDM(startDate)}–${formatDateShortDM(endDate)}`;
  }
  if (startDate) return `Từ ${formatDateShortDM(startDate)}`;
  if (endDate) return `Đến ${formatDateShortDM(endDate)}`;
  return null;
};

export function ScheduleGrid({
  entries,
  overrides,
  viewMode,
  weekStart,
  freeSlots,
  onEmptyCellClick,
  onSelectEntry,
  onSelectUnmatchedOverride,
}: ScheduleGridProps) {
  const todayStr = getTodayDateStr();
  const todayDow = getDayOfWeekFromDate(todayStr);

  const upcomingCountByClass = useMemo(() => {
    const map = new Map<string, number>();
    for (const ov of overrides) {
      if (ov.date >= todayStr) {
        const key = ov.classCode.toUpperCase();
        map.set(key, (map.get(key) ?? 0) + 1);
      }
    }
    return map;
  }, [overrides, todayStr]);

  const entryByClass = useMemo(() => {
    const map = new Map<string, ScheduleEntry>();
    for (const e of entries) {
      const key = e.classCode.toUpperCase();
      if (!map.has(key)) map.set(key, e);
    }
    return map;
  }, [entries]);

  const columns = useMemo(() => {
    return DAYS_OF_WEEK.map(({ day, label, shortLabel }) => {
      const colDate =
        viewMode === "week" ? addDaysToDateStr(weekStart, day - 2) : null;
      const isToday =
        viewMode === "week" ? colDate === todayStr : day === todayDow;

      const blocks: GridBlock[] = [];
      if (viewMode === "semester") {
        for (const entry of entries) {
          if (entry.dayOfWeek !== day) continue;
          blocks.push({
            kind: "entry",
            id: entry._id,
            entry,
            startPeriod: entry.startPeriod,
            endPeriod: entry.endPeriod,
            cancelled: false,
            upcomingOverrideCount:
              upcomingCountByClass.get(entry.classCode.toUpperCase()) ?? 0,
          });
        }
      } else if (colDate) {
        const dayOverrides = overrides.filter((o) => o.date === colDate);
        const cancels = dayOverrides.filter((o) => o.type === "cancel");
        const makeups = dayOverrides.filter((o) => o.type === "makeup");

        for (const entry of entries) {
          if (!isEntryActiveOnDate(entry, colDate)) continue;
          const cls = entry.classCode.toUpperCase();
          const matchedCancel = cancels.find(
            (ov) =>
              ov.classCode.toUpperCase() === cls &&
              ov.startPeriod <= entry.endPeriod &&
              ov.endPeriod >= entry.startPeriod,
          );
          blocks.push({
            kind: "entry",
            id: entry._id,
            entry,
            startPeriod: entry.startPeriod,
            endPeriod: entry.endPeriod,
            cancelled: Boolean(matchedCancel),
            cancelReason: matchedCancel?.reason,
            upcomingOverrideCount: 0,
          });
        }

        for (const ov of makeups) {
          blocks.push({
            kind: "makeup",
            id: `makeup-${ov._id}`,
            override: ov,
            startPeriod: ov.startPeriod,
            endPeriod: ov.endPeriod,
          });
        }
      }

      return {
        day,
        label,
        shortLabel,
        colDate,
        isToday,
        positioned: layoutDayBlocks(blocks),
      };
    });
  }, [
    entries,
    overrides,
    viewMode,
    weekStart,
    todayStr,
    todayDow,
    upcomingCountByClass,
  ]);

  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-[var(--shadow-soft)] beautiful-scrollbar">
      <div className="min-w-[840px]">
        {/* Header Row */}
        <div className="flex border-b border-border bg-muted/40">
          <div className="sticky left-0 z-20 flex w-[84px] shrink-0 flex-col items-center justify-center border-r border-border bg-card px-2 py-2.5 text-xs font-semibold text-muted-foreground">
            <span>Tiết</span>
            <span className="text-[10px] font-normal">Giờ UIT</span>
          </div>
          <div className="grid flex-1 grid-cols-7 divide-x divide-border">
            {columns.map(({ day, label, colDate, isToday }) => (
              <div
                key={day}
                className={cn(
                  "flex flex-col items-center justify-center px-2 py-2.5 text-center transition-smooth",
                  isToday && "bg-primary/10 text-primary",
                )}
              >
                <span
                  className={cn(
                    "text-xs font-semibold sm:text-sm",
                    isToday ? "text-primary" : "text-foreground",
                  )}
                >
                  {label}
                </span>
                {colDate ? (
                  <span
                    className={cn(
                      "mt-0.5 text-[11px] tabular-nums",
                      isToday
                        ? "font-semibold text-primary"
                        : "text-muted-foreground",
                    )}
                  >
                    {formatDateDMY(colDate)}
                  </span>
                ) : isToday ? (
                  <span className="mt-0.5 text-[10px] font-medium text-primary">
                    Hôm nay
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </div>

        {/* Body Rows */}
        <div className="flex">
          {/* Sticky Left Period Column */}
          <div className="sticky left-0 z-20 w-[84px] shrink-0 border-r border-border bg-card">
            {UIT_PERIODS.map(({ period, start, end }) => (
              <div
                key={period}
                style={{ height: ROW_HEIGHT }}
                className={cn(
                  "flex flex-col items-center justify-center border-b border-border/70 px-1.5 text-center last:border-b-0",
                  period === 5 && "border-b-2 border-border",
                )}
              >
                <span className="text-xs font-semibold text-foreground">
                  Tiết {period}
                </span>
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  {start}
                </span>
                <span className="text-[9px] tabular-nums text-muted-foreground/75">
                  {end}
                </span>
              </div>
            ))}
          </div>

          {/* 7 Day Columns */}
          <div className="grid flex-1 grid-cols-7 divide-x divide-border">
            {columns.map(({ day, label, isToday, positioned }) => (
              <div
                key={day}
                style={{ height: GRID_HEIGHT }}
                className={cn("relative", isToday && "bg-primary/[0.03]")}
              >
                {/* Background Period Cells */}
                {UIT_PERIODS.map(({ period, start, end }) => {
                  const freeCell = freeSlots?.grid?.[day]?.[period];
                  const isAllFree = Boolean(freeCell?.allFree);
                  const cellTitle = freeCell
                    ? isAllFree
                      ? `Rảnh chung (${freeCell.freeCount}/${freeCell.totalCount} người) · ${label} Tiết ${period} (${start}–${end})`
                      : `${freeCell.freeCount}/${freeCell.totalCount} người rảnh · ${label} Tiết ${period} (${start}–${end})`
                    : `${label} · Tiết ${period} (${start}–${end}) · Nhấn để thêm môn`;

                  return (
                    <button
                      key={period}
                      type="button"
                      onClick={() => onEmptyCellClick(day, period)}
                      title={cellTitle}
                      aria-label={cellTitle}
                      style={{ height: ROW_HEIGHT }}
                      className={cn(
                        "group relative flex w-full cursor-pointer items-center justify-center border-b border-border/60 text-left transition-smooth last:border-b-0 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring outline-none",
                        period === 5 && "border-b-2 border-border",
                        isAllFree
                          ? "bg-emerald-500/12 hover:bg-emerald-500/20 dark:bg-emerald-400/15 dark:hover:bg-emerald-400/25"
                          : "hover:bg-muted/60",
                      )}
                    >
                      {isAllFree ? (
                        <span className="rounded-full bg-emerald-600/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300">
                          Rảnh chung
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium text-muted-foreground opacity-0 transition-opacity group-hover:opacity-70">
                          +
                        </span>
                      )}
                    </button>
                  );
                })}

                {/* Positioned Class & Make-Up Cards */}
                <div className="pointer-events-none absolute inset-0">
                  {positioned.map(({ block, col, totalCols }) => {
                    const span = block.endPeriod - block.startPeriod + 1;
                    const top = (block.startPeriod - 1) * ROW_HEIGHT + 2;
                    const height = span * ROW_HEIGHT - 4;
                    const widthPct = 100 / totalCols;
                    const leftPct = col * widthPct;

                    if (block.kind === "makeup") {
                      const ov = block.override;
                      const matchedEntry = entryByClass.get(
                        ov.classCode.toUpperCase(),
                      );
                      return (
                        <button
                          key={block.id}
                          type="button"
                          onClick={() => {
                            if (matchedEntry) {
                              onSelectEntry(matchedEntry);
                            } else {
                              onSelectUnmatchedOverride?.(ov);
                            }
                          }}
                          style={{
                            top,
                            height,
                            left: `calc(${leftPct}% + 2px)`,
                            width: `calc(${widthPct}% - 4px)`,
                          }}
                          title={`Học bù: ${ov.courseName || ov.classCode} (${ov.classCode})${ov.room ? ` · ${ov.room}` : ""}${ov.reason ? ` · ${ov.reason}` : ""}`}
                          className="pointer-events-auto absolute z-10 flex cursor-pointer flex-col overflow-hidden rounded-lg border border-amber-400/80 bg-amber-50/95 p-1.5 pl-2.5 text-left text-amber-950 shadow-2xs transition-smooth hover:bg-amber-100/95 focus-visible:ring-2 focus-visible:ring-ring outline-none dark:border-amber-600/80 dark:bg-amber-950/75 dark:text-amber-100 dark:hover:bg-amber-900/75"
                        >
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-0 left-0 w-1 bg-amber-500"
                          />
                          <div className="flex items-center gap-1">
                            <span className="inline-flex shrink-0 items-center rounded bg-amber-500 px-1 py-[1px] text-[9px] font-bold text-white uppercase">
                              Học bù
                            </span>
                            <span className="truncate text-[10px] font-medium text-amber-800 dark:text-amber-200">
                              {ov.classCode}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[11px] font-semibold leading-tight">
                            {ov.courseName || ov.classCode}
                          </p>
                          {ov.room ? (
                            <p className="mt-auto flex items-center gap-0.5 truncate text-[10px] text-amber-800/90 dark:text-amber-200/90">
                              <MapPin className="size-2.5 shrink-0" aria-hidden="true" />
                              <span className="truncate">{ov.room}</span>
                            </p>
                          ) : null}
                        </button>
                      );
                    }

                    const { entry, cancelled, cancelReason, upcomingOverrideCount } =
                      block;
                    const palette = hashCoursePalette(entry.courseCode);
                    const dateSpan =
                      viewMode === "semester"
                        ? formatDateRangeCompact(entry.startDate, entry.endDate)
                        : null;
                    const isCompact = span === 1 || totalCols > 1;

                    return (
                      <button
                        key={block.id}
                        type="button"
                        onClick={() => onSelectEntry(entry)}
                        style={{
                          top,
                          height,
                          left: `calc(${leftPct}% + 2px)`,
                          width: `calc(${widthPct}% - 4px)`,
                        }}
                        title={`${entry.courseName} (${entry.classCode})${entry.room ? ` · Phòng ${entry.room}` : ""}${cancelled ? ` · NGHỈ${cancelReason ? `: ${cancelReason}` : ""}` : ""}`}
                        className={cn(
                          "pointer-events-auto absolute z-10 flex cursor-pointer flex-col overflow-hidden rounded-lg border p-1.5 pl-2.5 text-left shadow-2xs transition-smooth focus-visible:ring-2 focus-visible:ring-ring outline-none",
                          cancelled
                            ? "border-destructive/45 bg-muted/85 text-muted-foreground opacity-75 hover:opacity-95"
                            : palette.card,
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "absolute inset-y-0 left-0 w-1",
                            cancelled ? "bg-destructive" : palette.accent,
                          )}
                        />

                        <div className="flex items-start justify-between gap-1">
                          <p
                            className={cn(
                              "text-[11px] font-semibold leading-tight",
                              span >= 3 ? "line-clamp-3" : span === 2 ? "line-clamp-2" : "line-clamp-1",
                              cancelled && "line-through",
                            )}
                          >
                            {entry.courseName}
                          </p>
                          {cancelled ? (
                            <span className="shrink-0 rounded bg-destructive px-1 py-0.5 text-[9px] font-bold text-destructive-foreground uppercase">
                              Nghỉ
                            </span>
                          ) : null}
                        </div>

                        <div className="mt-0.5 flex items-center gap-1">
                          <p
                            className={cn(
                              "min-w-0 truncate text-[10px] font-medium",
                              cancelled ? "text-muted-foreground" : palette.sub,
                            )}
                          >
                            {entry.classCode}
                          </p>
                          {span === 1 && entry.intervalWeeks === 2 ? (
                            <span className="shrink-0 rounded bg-primary/15 px-1 py-[1px] text-[8.5px] font-semibold text-primary">
                              2w
                            </span>
                          ) : null}
                          {span === 1 && upcomingOverrideCount > 0 ? (
                            <span
                              className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-500/20 px-1 py-[1px] text-[8.5px] font-semibold text-amber-800 dark:text-amber-200"
                              title={`Có ${upcomingOverrideCount} thay đổi nghỉ/bù sắp tới`}
                            >
                              <CalendarClock className="size-2.5" aria-hidden="true" />
                              {upcomingOverrideCount}
                            </span>
                          ) : null}
                        </div>

                        {!isCompact && entry.room ? (
                          <p
                            className={cn(
                              "mt-0.5 flex items-center gap-0.5 truncate text-[10px]",
                              cancelled ? "text-muted-foreground" : palette.sub,
                            )}
                          >
                            <MapPin className="size-2.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{entry.room}</span>
                          </p>
                        ) : isCompact && entry.room && span >= 2 ? (
                          <p
                            className={cn(
                              "truncate text-[9.5px]",
                              cancelled ? "text-muted-foreground" : palette.sub,
                            )}
                          >
                            {entry.room}
                          </p>
                        ) : null}

                        {span >= 2 &&
                        (dateSpan ||
                          entry.intervalWeeks === 2 ||
                          upcomingOverrideCount > 0) ? (
                          <div className="mt-auto flex flex-wrap items-center gap-1 pt-1">
                            {dateSpan ? (
                              <span className="rounded bg-background/70 px-1 py-[1px] text-[9px] font-medium tabular-nums text-foreground/80">
                                {dateSpan}
                              </span>
                            ) : null}
                            {entry.intervalWeeks === 2 ? (
                              <span className="rounded bg-primary/15 px-1 py-[1px] text-[9px] font-semibold text-primary">
                                Cách tuần
                              </span>
                            ) : null}
                            {upcomingOverrideCount > 0 ? (
                              <span
                                className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1 py-[1px] text-[9px] font-semibold text-amber-800 dark:text-amber-200"
                                title={`Có ${upcomingOverrideCount} thay đổi nghỉ/bù sắp tới`}
                              >
                                <CalendarClock className="size-2.5" aria-hidden="true" />
                                {upcomingOverrideCount}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
