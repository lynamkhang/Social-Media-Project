import { useEffect, useState } from "react";
import { toast } from "sonner";
import { scheduleService } from "@/services/scheduleService";
import {
  DAYS_OF_WEEK,
  UIT_PERIODS,
  type ScheduleEntry,
} from "@/types/schedule";
import { cn, extractApiErrorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface ScheduleEntryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  entry?: ScheduleEntry | null;
  defaultSemester?: string | null;
  prefillDayOfWeek?: number;
  prefillStartPeriod?: number;
  onSaved: (entry: ScheduleEntry) => void | Promise<void>;
}

const TERMS = ["HK1", "HK2", "HK3"] as const;
type Term = (typeof TERMS)[number];

const parseSemester = (sem?: string | null): { term: Term; year: number } => {
  const m = sem ? /^(HK[123]) (\d{4})-(\d{4})$/.exec(sem) : null;
  if (m && Number(m[3]) === Number(m[2]) + 1) {
    return { term: m[1] as Term, year: Number(m[2]) };
  }
  const now = new Date();
  const y = now.getFullYear();
  const mo = now.getMonth() + 1;
  if (mo >= 9) return { term: "HK1", year: y };
  if (mo === 1) return { term: "HK1", year: y - 1 };
  if (mo >= 2 && mo <= 6) return { term: "HK2", year: y - 1 };
  return { term: "HK3", year: y - 1 };
};

export function ScheduleEntryModal({
  open,
  onOpenChange,
  mode,
  entry,
  defaultSemester,
  prefillDayOfWeek,
  prefillStartPeriod,
  onSaved,
}: ScheduleEntryModalProps) {
  const [term, setTerm] = useState<Term>("HK1");
  const [startYear, setStartYear] = useState<number>(new Date().getFullYear());
  const [classCode, setClassCode] = useState("");
  const [courseCode, setCourseCode] = useState("");
  const [courseName, setCourseName] = useState("");
  const [dayOfWeek, setDayOfWeek] = useState(2);
  const [startPeriod, setStartPeriod] = useState(1);
  const [endPeriod, setEndPeriod] = useState(3);
  const [room, setRoom] = useState("");
  const [lecturer, setLecturer] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [intervalWeeks, setIntervalWeeks] = useState<1 | 2>(1);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (mode === "edit" && entry) {
      const sem = parseSemester(entry.semester);
      setTerm(sem.term);
      setStartYear(sem.year);
      setClassCode(entry.classCode);
      setCourseCode(entry.courseCode);
      setCourseName(entry.courseName);
      setDayOfWeek(entry.dayOfWeek);
      setStartPeriod(entry.startPeriod);
      setEndPeriod(entry.endPeriod);
      setRoom(entry.room || "");
      setLecturer(entry.lecturer || "");
      setStartDate(entry.startDate ?? "");
      setEndDate(entry.endDate ?? "");
      setIntervalWeeks(entry.intervalWeeks === 2 ? 2 : 1);
    } else {
      const sem = parseSemester(defaultSemester);
      const startP = prefillStartPeriod ?? 1;
      setTerm(sem.term);
      setStartYear(sem.year);
      setClassCode("");
      setCourseCode("");
      setCourseName("");
      setDayOfWeek(prefillDayOfWeek ?? 2);
      setStartPeriod(startP);
      setEndPeriod(Math.min(11, startP + 2));
      setRoom("");
      setLecturer("");
      setStartDate("");
      setEndDate("");
      setIntervalWeeks(1);
    }
  }, [open, mode, entry, defaultSemester, prefillDayOfWeek, prefillStartPeriod]);

  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from(
    new Set([
      ...Array.from({ length: 7 }, (_, i) => currentYear - 4 + i),
      startYear,
    ]),
  ).sort((a, b) => b - a);

  const periodInvalid = startPeriod > endPeriod;
  const dateInvalid = Boolean(startDate && endDate && startDate > endDate);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const trimmedClass = classCode.trim().toUpperCase();
    const trimmedName = courseName.trim();
    if (!trimmedClass) {
      setError("Vui lòng nhập mã lớp (ví dụ: IE224.P11.CNCL).");
      return;
    }
    if (!trimmedName) {
      setError("Vui lòng nhập tên môn học.");
      return;
    }
    if (periodInvalid) {
      setError("Tiết kết thúc phải lớn hơn hoặc bằng tiết bắt đầu.");
      return;
    }
    if (dateInvalid) {
      setError("Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.");
      return;
    }

    setError(null);
    setSaving(true);
    const derivedCourseCode =
      courseCode.trim().toUpperCase().slice(0, 20) ||
      trimmedClass.split(".")[0].slice(0, 20);
    const semester = `${term} ${startYear}-${startYear + 1}`;
    const payload = {
      classCode: trimmedClass,
      courseCode: derivedCourseCode,
      courseName: trimmedName,
      dayOfWeek,
      startPeriod,
      endPeriod,
      room: room.trim(),
      lecturer: lecturer.trim(),
      startDate: startDate || null,
      endDate: endDate || null,
      intervalWeeks,
    };

    try {
      const saved =
        mode === "edit" && entry
          ? await scheduleService.updateEntry(entry._id, payload)
          : await scheduleService.createEntry({ ...payload, semester });

      toast.success(
        mode === "edit" ? "Đã cập nhật môn học." : "Đã thêm môn học vào lịch.",
      );
      await onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      const msg = extractApiErrorMessage(err, "Không thể lưu môn học.");
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto beautiful-scrollbar">
        <DialogHeader>
          <DialogTitle>
            {mode === "edit" ? "Chỉnh sửa lớp học" : "Thêm lớp học thủ công"}
          </DialogTitle>
          <DialogDescription>
            {mode === "edit"
              ? `Cập nhật thông tin cho lớp ${entry?.classCode ?? ""}.`
              : "Nhập thông tin lớp học theo khung 11 tiết UIT."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "create" ? (
            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">
                Học kỳ
              </label>
              <div className="flex gap-2">
                <select
                  aria-label="Học kỳ"
                  value={term}
                  onChange={(e) => setTerm(e.target.value as Term)}
                  className="h-10 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 dark:bg-muted/40"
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
                  className="h-10 flex-1 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 dark:bg-muted/40"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}-{y + 1}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="entry-class-code"
                className="text-xs font-semibold text-foreground"
              >
                Mã lớp <span className="text-destructive">*</span>
              </label>
              <Input
                id="entry-class-code"
                value={classCode}
                onChange={(e) => setClassCode(e.target.value)}
                placeholder="IE224.P11.CNCL"
                maxLength={40}
                required
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="entry-course-code"
                className="text-xs font-semibold text-foreground"
              >
                Mã môn
              </label>
              <Input
                id="entry-course-code"
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value)}
                placeholder={
                  classCode.trim()
                    ? classCode.trim().toUpperCase().split(".")[0]
                    : "Tự động từ mã lớp"
                }
                maxLength={20}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="entry-course-name"
              className="text-xs font-semibold text-foreground"
            >
              Tên môn học <span className="text-destructive">*</span>
            </label>
            <Input
              id="entry-course-name"
              value={courseName}
              onChange={(e) => setCourseName(e.target.value)}
              placeholder="Kiến trúc hướng dịch vụ"
              maxLength={160}
              required
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <label
                htmlFor="entry-day"
                className="text-xs font-semibold text-foreground"
              >
                Thứ
              </label>
              <select
                id="entry-day"
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(Number(e.target.value))}
                className="h-10 w-full rounded-lg border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 dark:bg-muted/40"
              >
                {DAYS_OF_WEEK.map((d) => (
                  <option key={d.day} value={d.day}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="entry-start-period"
                className="text-xs font-semibold text-foreground"
              >
                Tiết BĐ
              </label>
              <select
                id="entry-start-period"
                value={startPeriod}
                onChange={(e) => setStartPeriod(Number(e.target.value))}
                aria-invalid={periodInvalid}
                className="h-10 w-full rounded-lg border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 dark:bg-muted/40"
              >
                {UIT_PERIODS.map((p) => (
                  <option key={p.period} value={p.period}>
                    Tiết {p.period} ({p.start})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="entry-end-period"
                className="text-xs font-semibold text-foreground"
              >
                Tiết KT
              </label>
              <select
                id="entry-end-period"
                value={endPeriod}
                onChange={(e) => setEndPeriod(Number(e.target.value))}
                aria-invalid={periodInvalid}
                className="h-10 w-full rounded-lg border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 dark:bg-muted/40"
              >
                {UIT_PERIODS.map((p) => (
                  <option key={p.period} value={p.period}>
                    Tiết {p.period} ({p.end})
                  </option>
                ))}
              </select>
            </div>
          </div>
          {periodInvalid ? (
            <p className="text-xs font-medium text-destructive">
              Tiết kết thúc phải lớn hơn hoặc bằng tiết bắt đầu.
            </p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="entry-room"
                className="text-xs font-semibold text-foreground"
              >
                Phòng học
              </label>
              <Input
                id="entry-room"
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                placeholder="B2.04"
                maxLength={60}
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="entry-lecturer"
                className="text-xs font-semibold text-foreground"
              >
                Giảng viên
              </label>
              <Input
                id="entry-lecturer"
                value={lecturer}
                onChange={(e) => setLecturer(e.target.value)}
                placeholder="TS. Nguyễn Văn A"
                maxLength={120}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="entry-start-date"
                className="text-xs font-semibold text-foreground"
              >
                Ngày bắt đầu
              </label>
              <Input
                id="entry-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                aria-invalid={dateInvalid}
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="entry-end-date"
                className="text-xs font-semibold text-foreground"
              >
                Ngày kết thúc
              </label>
              <Input
                id="entry-end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                aria-invalid={dateInvalid}
              />
            </div>
          </div>
          {dateInvalid ? (
            <p className="text-xs font-medium text-destructive">
              Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.
            </p>
          ) : null}

          <div className="space-y-1">
            <span className="text-xs font-semibold text-foreground">Chu kỳ</span>
            <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-border bg-muted/40 p-1">
              <button
                type="button"
                onClick={() => setIntervalWeeks(1)}
                className={cn(
                  "cursor-pointer rounded-md py-1.5 text-xs font-medium transition-smooth",
                  intervalWeeks === 1
                    ? "bg-card text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Hàng tuần
              </button>
              <button
                type="button"
                onClick={() => setIntervalWeeks(2)}
                className={cn(
                  "cursor-pointer rounded-md py-1.5 text-xs font-medium transition-smooth",
                  intervalWeeks === 2
                    ? "bg-card text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Cách tuần (2 tuần/lần)
              </button>
            </div>
          </div>

          {error ? (
            <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              loading={saving}
              disabled={periodInvalid || dateInvalid}
            >
              {mode === "edit" ? "Lưu thay đổi" : "Thêm vào lịch"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
