import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Download,
  FileSpreadsheet,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { scheduleService } from "@/services/scheduleService";
import {
  DAYS_OF_WEEK,
  UIT_PERIODS,
  downloadSampleScheduleCsv,
  type ParsedScheduleResponse,
  type ScheduleEntryInput,
} from "@/types/schedule";
import { cn, extractApiErrorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface ScheduleImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultSemester?: string | null;
  onImported: (semester: string) => void | Promise<void>;
}

interface EditableRow extends ScheduleEntryInput {
  _rowId: string;
}

const TERMS = ["HK1", "HK2", "HK3"] as const;
type Term = (typeof TERMS)[number];

const inferCurrentSemester = (): { term: Term; year: number } => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  if (m >= 9) return { term: "HK1", year: y };
  if (m === 1) return { term: "HK1", year: y - 1 };
  if (m >= 2 && m <= 6) return { term: "HK2", year: y - 1 };
  return { term: "HK3", year: y - 1 };
};

const parseSemesterParts = (
  sem?: string | null,
): { term: Term; year: number } => {
  const m = sem ? /^(HK[123]) (\d{4})-(\d{4})$/.exec(sem) : null;
  if (m && Number(m[3]) === Number(m[2]) + 1) {
    return { term: m[1] as Term, year: Number(m[2]) };
  }
  return inferCurrentSemester();
};

const validateRow = (row: EditableRow): string | null => {
  if (!row.classCode.trim()) return "Thiếu mã lớp";
  if (!row.courseName.trim()) return "Thiếu tên môn";
  if (row.startPeriod > row.endPeriod) return "Tiết BĐ > Tiết KT";
  if (row.startDate && row.endDate && row.startDate > row.endDate) {
    return "Ngày BĐ > Ngày KT";
  }
  return null;
};

export function ScheduleImportModal({
  open,
  onOpenChange,
  defaultSemester,
  onImported,
}: ScheduleImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const initialSem = parseSemesterParts(defaultSemester);

  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [parsed, setParsed] = useState<ParsedScheduleResponse | null>(null);
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [term, setTerm] = useState<Term>(initialSem.term);
  const [startYear, setStartYear] = useState<number>(initialSem.year);
  const [mode, setMode] = useState<"merge" | "replace">("merge");

  useEffect(() => {
    if (!open || parsed) return;
    const sem = parseSemesterParts(defaultSemester);
    setTerm(sem.term);
    setStartYear(sem.year);
  }, [open, parsed, defaultSemester]);

  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from(
    new Set([
      ...Array.from({ length: 7 }, (_, i) => currentYear - 4 + i),
      startYear,
    ]),
  ).sort((a, b) => b - a);

  const resetState = () => {
    const sem = parseSemesterParts(defaultSemester);
    setDragging(false);
    setParsing(false);
    setSaving(false);
    setParseError(null);
    setFileName("");
    setParsed(null);
    setRows([]);
    setTerm(sem.term);
    setStartYear(sem.year);
    setMode("merge");
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && !saving) {
      resetState();
    }
    onOpenChange(nextOpen);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setParseError(null);
    setParsing(true);
    setFileName(file.name);
    try {
      const result = await scheduleService.parseFile(file);
      const sem = parseSemesterParts(result.detectedSemester || defaultSemester);
      setParsed(result);
      setTerm(sem.term);
      setStartYear(sem.year);
      setRows(
        result.entries.map((entry, idx) => ({
          ...entry,
          _rowId: `row-${Date.now()}-${idx}`,
        })),
      );
    } catch (err) {
      const msg = extractApiErrorMessage(
        err,
        "Không thể đọc file lịch học. Vui lòng kiểm tra định dạng .ics, .csv hoặc .xlsx.",
      );
      setParseError(msg);
      toast.error(msg);
    } finally {
      setParsing(false);
    }
  };

  const updateRow = (rowId: string, patch: Partial<ScheduleEntryInput>) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r._rowId !== rowId) return r;
        const next = { ...r, ...patch };
        if (patch.classCode !== undefined) {
          const prevPrefix = r.classCode.trim().split(".")[0];
          if (!r.courseCode || r.courseCode === prevPrefix) {
            next.courseCode = patch.classCode
              .trim()
              .toUpperCase()
              .split(".")[0]
              .slice(0, 20);
          }
        }
        return next;
      }),
    );
  };

  const removeRow = (rowId: string) => {
    setRows((prev) => prev.filter((r) => r._rowId !== rowId));
  };

  const invalidCount = rows.reduce(
    (count, row) => count + (validateRow(row) ? 1 : 0),
    0,
  );
  const exceedsLimit = rows.length > 100;
  const semesterValue = `${term} ${startYear}-${startYear + 1}`;

  const handleImport = async () => {
    if (!parsed || rows.length === 0 || invalidCount > 0 || exceedsLimit || saving) {
      return;
    }
    setSaving(true);
    try {
      const payloadEntries: ScheduleEntryInput[] = rows.map(
        ({ _rowId: _unused, ...rest }) => {
          void _unused;
          const classCode = rest.classCode.trim().toUpperCase();
          return {
            ...rest,
            classCode,
            courseCode:
              rest.courseCode?.trim().toUpperCase().slice(0, 20) ||
              classCode.split(".")[0].slice(0, 20),
            courseName: rest.courseName.trim(),
            room: rest.room?.trim() ?? "",
            lecturer: rest.lecturer?.trim() ?? "",
            startDate: rest.startDate || null,
            endDate: rest.endDate || null,
            intervalWeeks: rest.intervalWeeks === 2 ? 2 : 1,
          };
        },
      );

      const res = await scheduleService.importEntries({
        semester: semesterValue,
        mode,
        entries: payloadEntries,
        source: parsed.source,
      });

      toast.success(
        `Đã nhập ${res.importedCount} lớp học vào ${res.semester}.`,
      );
      await onImported(res.semester);
      resetState();
      onOpenChange(false);
    } catch (err) {
      toast.error(
        extractApiErrorMessage(err, "Không thể lưu thời khóa biểu."),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-4xl overflow-y-auto beautiful-scrollbar">
        <DialogHeader>
          <DialogTitle>Nhập thời khóa biểu</DialogTitle>
          <DialogDescription>
            Hỗ trợ file <code className="font-semibold">.ics</code> xuất từ UIT
            Portal, hoặc bảng tính <code className="font-semibold">.csv</code> /{" "}
            <code className="font-semibold">.xlsx</code> (tối đa 2 MB).
          </DialogDescription>
        </DialogHeader>

        <input
          ref={fileInputRef}
          type="file"
          accept=".ics,.csv,.xlsx"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            void handleFile(file);
          }}
        />

        {!parsed ? (
          <div className="space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                void handleFile(e.dataTransfer.files?.[0]);
              }}
              className={cn(
                "flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-smooth",
                dragging
                  ? "border-primary bg-primary/5"
                  : "border-border bg-muted/30 hover:border-primary/50",
              )}
            >
              {parsing ? (
                <>
                  <Loader2 className="mb-3 size-9 animate-spin text-primary" />
                  <p className="text-sm font-medium text-foreground">
                    Đang phân tích {fileName}...
                  </p>
                </>
              ) : (
                <>
                  <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Upload className="size-6" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-semibold text-foreground">
                    Kéo thả file lịch học vào đây
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Chọn file .ics từ UIT Portal, hoặc .csv / .xlsx theo mẫu
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <Button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload className="size-4" aria-hidden="true" />
                      Chọn file
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={downloadSampleScheduleCsv}
                    >
                      <Download className="size-4" aria-hidden="true" />
                      Tải CSV mẫu
                    </Button>
                  </div>
                </>
              )}
            </div>

            {parseError ? (
              <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{parseError}</span>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-4">
            {/* File & Semester / Mode Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2 text-sm">
                <FileSpreadsheet
                  className="size-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <span className="truncate font-medium text-foreground">
                  {fileName}
                </span>
                <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                  {rows.length} lớp
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                loading={parsing}
                onClick={() => fileInputRef.current?.click()}
                disabled={saving}
              >
                Chọn file khác
              </Button>
            </div>

            {parseError ? (
              <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{parseError}</span>
              </div>
            ) : null}

            {exceedsLimit ? (
              <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  Tối đa 100 lớp mỗi học kỳ (hiện có {rows.length} dòng). Vui
                  lòng xóa bớt trước khi lưu.
                </span>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  Học kỳ áp dụng
                </label>
                <div className="flex gap-2">
                  <select
                    aria-label="Học kỳ"
                    value={term}
                    onChange={(e) => setTerm(e.target.value as Term)}
                    className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 dark:bg-muted/40"
                  >
                    {TERMS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Năm học"
                    value={startYear}
                    onChange={(e) => setStartYear(Number(e.target.value))}
                    className="h-9 flex-1 rounded-lg border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 dark:bg-muted/40"
                  >
                    {yearOptions.map((y) => (
                      <option key={y} value={y}>
                        {y}-{y + 1}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-foreground">
                  Chế độ nhập
                </span>
                <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-border bg-muted/40 p-1">
                  <button
                    type="button"
                    onClick={() => setMode("merge")}
                    className={cn(
                      "cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition-smooth",
                      mode === "merge"
                        ? "bg-card text-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Gộp vào học kỳ này
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("replace")}
                    className={cn(
                      "cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition-smooth",
                      mode === "replace"
                        ? "bg-card text-destructive shadow-2xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Thay thế toàn bộ
                  </button>
                </div>
              </div>
            </div>

            {parsed.errors.length > 0 ? (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                <p className="mb-1 flex items-center gap-1.5 font-semibold">
                  <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                  Lỗi phân tích ({parsed.errors.length})
                </p>
                <ul className="list-disc space-y-0.5 pl-4">
                  {parsed.errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {parsed.warnings.length > 0 ? (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                <p className="mb-1 flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                  Cảnh báo ({parsed.warnings.length})
                </p>
                <ul className="list-disc space-y-0.5 pl-4">
                  {parsed.warnings.map((warn, i) => (
                    <li key={i}>{warn}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* Editable Preview Table */}
            {rows.length === 0 ? (
              <div className="rounded-xl border border-border bg-muted/20 p-6 text-center text-sm text-muted-foreground">
                Không có lớp học nào để lưu. Hãy chọn file khác hoặc tải file CSV
                mẫu.
              </div>
            ) : (
              <div className="max-h-[340px] overflow-auto rounded-xl border border-border beautiful-scrollbar">
                <table className="w-full min-w-[720px] border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-muted text-muted-foreground">
                    <tr>
                      <th className="px-2.5 py-2 text-left font-semibold">
                        Mã lớp
                      </th>
                      <th className="px-2.5 py-2 text-left font-semibold">
                        Tên môn học
                      </th>
                      <th className="px-2 py-2 text-left font-semibold">Thứ</th>
                      <th className="px-2 py-2 text-left font-semibold">Tiết</th>
                      <th className="px-2 py-2 text-left font-semibold">Phòng</th>
                      <th className="px-2 py-2 text-left font-semibold">
                        Thời gian
                      </th>
                      <th className="w-9 px-1.5 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {rows.map((row) => {
                      const err = validateRow(row);
                      return (
                        <tr
                          key={row._rowId}
                          className={cn(err && "bg-destructive/5")}
                        >
                          <td className="px-2 py-1.5 align-top">
                            <input
                              type="text"
                              aria-label="Mã lớp"
                              maxLength={40}
                              value={row.classCode}
                              onChange={(e) =>
                                updateRow(row._rowId, {
                                  classCode: e.target.value,
                                })
                              }
                              className="h-8 w-28 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus-visible:border-ring"
                            />
                            {err ? (
                              <p className="mt-0.5 text-[10px] font-medium text-destructive">
                                {err}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-2 py-1.5 align-top">
                            <input
                              type="text"
                              aria-label="Tên môn học"
                              maxLength={160}
                              value={row.courseName}
                              onChange={(e) =>
                                updateRow(row._rowId, {
                                  courseName: e.target.value,
                                })
                              }
                              className="h-8 w-44 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus-visible:border-ring"
                            />
                          </td>
                          <td className="px-2 py-1.5 align-top">
                            <select
                              aria-label="Thứ"
                              value={row.dayOfWeek}
                              onChange={(e) =>
                                updateRow(row._rowId, {
                                  dayOfWeek: Number(e.target.value),
                                })
                              }
                              className="h-8 rounded-md border border-input bg-background px-1.5 text-xs text-foreground outline-none focus-visible:border-ring"
                            >
                              {DAYS_OF_WEEK.map((d) => (
                                <option key={d.day} value={d.day}>
                                  {d.shortLabel}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5 align-top">
                            <div className="flex items-center gap-1">
                              <select
                                aria-label="Tiết bắt đầu"
                                value={row.startPeriod}
                                onChange={(e) =>
                                  updateRow(row._rowId, {
                                    startPeriod: Number(e.target.value),
                                  })
                                }
                                className="h-8 rounded-md border border-input bg-background px-1 text-xs text-foreground outline-none focus-visible:border-ring"
                              >
                                {UIT_PERIODS.map((p) => (
                                  <option key={p.period} value={p.period}>
                                    {p.period}
                                  </option>
                                ))}
                              </select>
                              <span className="text-muted-foreground">–</span>
                              <select
                                aria-label="Tiết kết thúc"
                                value={row.endPeriod}
                                onChange={(e) =>
                                  updateRow(row._rowId, {
                                    endPeriod: Number(e.target.value),
                                  })
                                }
                                className="h-8 rounded-md border border-input bg-background px-1 text-xs text-foreground outline-none focus-visible:border-ring"
                              >
                                {UIT_PERIODS.map((p) => (
                                  <option key={p.period} value={p.period}>
                                    {p.period}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </td>
                          <td className="px-2 py-1.5 align-top">
                            <input
                              type="text"
                              aria-label="Phòng"
                              value={row.room ?? ""}
                              onChange={(e) =>
                                updateRow(row._rowId, { room: e.target.value })
                              }
                              className="h-8 w-20 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus-visible:border-ring"
                            />
                          </td>
                          <td className="px-2 py-1.5 align-top">
                            <div className="flex items-center gap-1">
                              <input
                                type="date"
                                aria-label="Ngày bắt đầu"
                                value={row.startDate ?? ""}
                                onChange={(e) =>
                                  updateRow(row._rowId, {
                                    startDate: e.target.value || null,
                                  })
                                }
                                className="h-8 w-[112px] rounded-md border border-input bg-background px-1.5 text-[11px] text-foreground outline-none focus-visible:border-ring"
                              />
                              <span className="text-muted-foreground">–</span>
                              <input
                                type="date"
                                aria-label="Ngày kết thúc"
                                value={row.endDate ?? ""}
                                onChange={(e) =>
                                  updateRow(row._rowId, {
                                    endDate: e.target.value || null,
                                  })
                                }
                                className="h-8 w-[112px] rounded-md border border-input bg-background px-1.5 text-[11px] text-foreground outline-none focus-visible:border-ring"
                              />
                            </div>
                          </td>
                          <td className="px-1.5 py-1.5 align-top text-center">
                            <button
                              type="button"
                              onClick={() => removeRow(row._rowId)}
                              aria-label={`Xóa dòng ${row.classCode}`}
                              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-smooth hover:bg-destructive/10 hover:text-destructive"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => handleOpenChange(false)}
          >
            Hủy
          </Button>
          {parsed ? (
            <Button
              type="button"
              loading={saving}
              disabled={rows.length === 0 || invalidCount > 0 || exceedsLimit}
              onClick={handleImport}
            >
              Lưu thời khóa biểu
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
