import { useEffect, useState } from "react";
import { Check, Loader2, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { scheduleService } from "@/services/scheduleService";
import { useAuthStore } from "@/stores/useAuthStore";
import {
  UIT_PERIODS,
  type LecturerOption,
  type ScheduleEntry,
  type ScheduleOverrideType,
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
import UserAvatar from "@/components/profile/UserAvatar";

interface ScheduleNoticeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry?: ScheduleEntry | null;
  semester?: string | null;
  entries?: ScheduleEntry[];
  onCreated: () => void | Promise<void>;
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

export function ScheduleNoticeModal({
  open,
  onOpenChange,
  entry,
  semester,
  entries = [],
  onCreated,
}: ScheduleNoticeModalProps) {
  const isLecturer = useAuthStore((s) => s.user?.role === "lecturer");

  const [tab, setTab] = useState<"propose" | "personal">("propose");
  const [term, setTerm] = useState<Term>("HK1");
  const [startYear, setStartYear] = useState<number>(new Date().getFullYear());
  const [classCode, setClassCode] = useState("");
  const [courseCode, setCourseCode] = useState("");
  const [courseName, setCourseName] = useState("");

  // Broadcast / Proposal fields
  const [cancelDate, setCancelDate] = useState("");
  const [cancelStartPeriod, setCancelStartPeriod] = useState(1);
  const [cancelEndPeriod, setCancelEndPeriod] = useState(3);
  const [hasMakeup, setHasMakeup] = useState(false);
  const [makeupDate, setMakeupDate] = useState("");
  const [makeupStartPeriod, setMakeupStartPeriod] = useState(1);
  const [makeupEndPeriod, setMakeupEndPeriod] = useState(3);
  const [makeupRoom, setMakeupRoom] = useState("");
  const [reason, setReason] = useState("");
  const [wantPost, setWantPost] = useState(false);

  // Student -> Lecturer search
  const [lecturerQuery, setLecturerQuery] = useState("");
  const [lecturers, setLecturers] = useState<LecturerOption[]>([]);
  const [loadingLecturers, setLoadingLecturers] = useState(false);
  const [selectedLecturerId, setSelectedLecturerId] = useState<string>("");

  // Student -> Personal override fields
  const [personalType, setPersonalType] =
    useState<ScheduleOverrideType>("cancel");
  const [personalDate, setPersonalDate] = useState("");
  const [personalStartPeriod, setPersonalStartPeriod] = useState(1);
  const [personalEndPeriod, setPersonalEndPeriod] = useState(3);
  const [personalRoom, setPersonalRoom] = useState("");
  const [personalReason, setPersonalReason] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const baseEntry = entry ?? entries[0] ?? null;
    const sem = parseSemester(entry?.semester ?? semester);
    setTab("propose");
    setTerm(sem.term);
    setStartYear(sem.year);
    setClassCode(entry?.classCode ?? (!isLecturer ? baseEntry?.classCode ?? "" : ""));
    setCourseCode(entry?.courseCode ?? (!isLecturer ? baseEntry?.courseCode ?? "" : ""));
    setCourseName(entry?.courseName ?? (!isLecturer ? baseEntry?.courseName ?? "" : ""));
    setCancelDate("");
    setCancelStartPeriod(entry?.startPeriod ?? baseEntry?.startPeriod ?? 1);
    setCancelEndPeriod(entry?.endPeriod ?? baseEntry?.endPeriod ?? 3);
    setHasMakeup(false);
    setMakeupDate("");
    setMakeupStartPeriod(entry?.startPeriod ?? baseEntry?.startPeriod ?? 1);
    setMakeupEndPeriod(entry?.endPeriod ?? baseEntry?.endPeriod ?? 3);
    setMakeupRoom(entry?.room ?? "");
    setReason("");
    setWantPost(false);
    setLecturerQuery("");
    setSelectedLecturerId("");
    setPersonalType("cancel");
    setPersonalDate("");
    setPersonalStartPeriod(entry?.startPeriod ?? baseEntry?.startPeriod ?? 1);
    setPersonalEndPeriod(entry?.endPeriod ?? baseEntry?.endPeriod ?? 3);
    setPersonalRoom(entry?.room ?? "");
    setPersonalReason("");
    setError(null);
  }, [open, entry, semester, entries, isLecturer]);

  const activeSemester = entry?.semester ?? `${term} ${startYear}-${startYear + 1}`;
  const trimmedClassCode = classCode.trim().toUpperCase();

  // Debounced lecturer search for student proposal tab
  useEffect(() => {
    if (!open || isLecturer || tab !== "propose") return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoadingLecturers(true);
      void scheduleService
        .searchLecturers({
          q: lecturerQuery.trim() || undefined,
          classCode: trimmedClassCode || undefined,
          semester: activeSemester,
        })
        .then((list) => {
          if (cancelled) return;
          setLecturers(list);
          setSelectedLecturerId((prev) => {
            if (prev && list.some((l) => l._id === prev)) return prev;
            const autoMatch = list.find((l) => l.matchesClass);
            return autoMatch ? autoMatch._id : prev;
          });
        })
        .catch(() => {
          if (!cancelled) setLecturers([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingLecturers(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, isLecturer, tab, lecturerQuery, trimmedClassCode, activeSemester]);

  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from(
    new Set([
      ...Array.from({ length: 7 }, (_, i) => currentYear - 4 + i),
      startYear,
    ]),
  ).sort((a, b) => b - a);

  const uniqueClasses = Array.from(
    new Map(entries.map((e) => [e.classCode.toUpperCase(), e])).values(),
  );

  const selectFromEntry = (picked: ScheduleEntry) => {
    setClassCode(picked.classCode);
    setCourseCode(picked.courseCode);
    setCourseName(picked.courseName);
    setCancelStartPeriod(picked.startPeriod);
    setCancelEndPeriod(picked.endPeriod);
    setMakeupStartPeriod(picked.startPeriod);
    setMakeupEndPeriod(picked.endPeriod);
    setMakeupRoom(picked.room);
    setPersonalStartPeriod(picked.startPeriod);
    setPersonalEndPeriod(picked.endPeriod);
    setPersonalRoom(picked.room);
  };

  const handleSubmitNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (!trimmedClassCode) {
      setError("Vui lòng nhập hoặc chọn mã lớp.");
      return;
    }
    if (!cancelDate && !hasMakeup) {
      setError("Vui lòng chọn ngày nghỉ hoặc bật lịch học bù.");
      return;
    }
    if (cancelDate && cancelStartPeriod > cancelEndPeriod) {
      setError("Tiết kết thúc nghỉ học phải lớn hơn hoặc bằng tiết bắt đầu.");
      return;
    }
    if (hasMakeup) {
      if (!makeupDate) {
        setError("Vui lòng chọn ngày học bù.");
        return;
      }
      if (makeupStartPeriod > makeupEndPeriod) {
        setError("Tiết kết thúc học bù phải lớn hơn hoặc bằng tiết bắt đầu.");
        return;
      }
    }
    if (!isLecturer && !selectedLecturerId) {
      setError("Vui lòng chọn giảng viên duyệt thông báo.");
      return;
    }

    setSubmitting(true);
    try {
      await scheduleService.createNotice({
        semester: activeSemester,
        classCode: trimmedClassCode,
        courseCode:
          courseCode.trim().toUpperCase().slice(0, 20) ||
          trimmedClassCode.split(".")[0].slice(0, 20),
        courseName: courseName.trim() || undefined,
        lecturerId: isLecturer ? undefined : selectedLecturerId,
        cancelDate: cancelDate || null,
        cancelStartPeriod: cancelDate ? cancelStartPeriod : null,
        cancelEndPeriod: cancelDate ? cancelEndPeriod : null,
        makeup: hasMakeup
          ? {
              date: makeupDate,
              startPeriod: makeupStartPeriod,
              endPeriod: makeupEndPeriod,
              room: makeupRoom.trim(),
            }
          : null,
        reason: reason.trim(),
        wantPost,
      });

      toast.success(
        isLecturer
          ? `Đã gửi thông báo nghỉ / học bù tới lớp ${trimmedClassCode}.`
          : "Đã gửi đề xuất chờ giảng viên duyệt",
      );
      await onCreated();
      onOpenChange(false);
    } catch (err) {
      const msg = extractApiErrorMessage(err, "Không thể gửi thông báo lịch học.");
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitPersonal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (!trimmedClassCode) {
      setError("Vui lòng nhập hoặc chọn mã lớp.");
      return;
    }
    if (!personalDate) {
      setError("Vui lòng chọn ngày áp dụng.");
      return;
    }
    if (personalStartPeriod > personalEndPeriod) {
      setError("Tiết kết thúc phải lớn hơn hoặc bằng tiết bắt đầu.");
      return;
    }

    setSubmitting(true);
    try {
      await scheduleService.createPersonalOverride({
        semester: activeSemester,
        classCode: trimmedClassCode,
        courseCode:
          courseCode.trim().toUpperCase().slice(0, 20) ||
          trimmedClassCode.split(".")[0].slice(0, 20),
        courseName: courseName.trim() || trimmedClassCode,
        type: personalType,
        date: personalDate,
        startPeriod: personalStartPeriod,
        endPeriod: personalEndPeriod,
        room: personalType === "makeup" ? personalRoom.trim() : "",
        reason: personalReason.trim(),
      });
      toast.success("Đã lưu thay đổi vào lịch cá nhân.");
      await onCreated();
      onOpenChange(false);
    } catch (err) {
      const msg = extractApiErrorMessage(
        err,
        "Không thể lưu thay đổi lịch cá nhân.",
      );
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const classSelector = entry ? (
    <div className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs">
      <span className="font-semibold text-primary">{entry.classCode}</span>
      <span className="text-muted-foreground"> — {entry.courseName}</span>
      <span className="ml-1.5 text-muted-foreground">({entry.semester})</span>
    </div>
  ) : (
    <div className="space-y-2.5 rounded-xl border border-border bg-muted/25 p-3">
      <div className="flex gap-2">
        <select
          aria-label="Học kỳ"
          value={term}
          onChange={(e) => setTerm(e.target.value as Term)}
          className="h-9 rounded-lg border border-input bg-card px-2.5 text-xs text-foreground outline-none focus-visible:border-ring dark:bg-muted/40"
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
          className="h-9 flex-1 rounded-lg border border-input bg-card px-2.5 text-xs text-foreground outline-none focus-visible:border-ring dark:bg-muted/40"
        >
          {yearOptions.map((y) => (
            <option key={y} value={y}>
              {y}-{y + 1}
            </option>
          ))}
        </select>
      </div>

      {uniqueClasses.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {uniqueClasses.map((item) => (
            <button
              key={item._id}
              type="button"
              onClick={() => selectFromEntry(item)}
              className={cn(
                "cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition-smooth",
                trimmedClassCode === item.classCode.toUpperCase()
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {item.classCode}
            </button>
          ))}
        </div>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-2">
        <Input
          value={classCode}
          onChange={(e) => setClassCode(e.target.value)}
          placeholder="Mã lớp (VD: IE224.P11.CNCL)"
          maxLength={40}
          required
        />
        <Input
          value={courseName}
          onChange={(e) => setCourseName(e.target.value)}
          placeholder="Tên môn học (không bắt buộc)"
          maxLength={160}
        />
      </div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto beautiful-scrollbar">
        <DialogHeader>
          <DialogTitle>
            {isLecturer
              ? "Thông báo nghỉ / học bù cho cả lớp"
              : "Báo nghỉ / Học bù"}
          </DialogTitle>
          <DialogDescription>
            {isLecturer
              ? "Thông báo được duyệt ngay và gửi tới toàn bộ sinh viên đã nhập mã lớp này."
              : "Gửi giảng viên duyệt để thông báo cả lớp, hoặc chỉ lưu riêng trên lịch của bạn."}
          </DialogDescription>
        </DialogHeader>

        {!isLecturer ? (
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => {
                setTab("propose");
                setError(null);
              }}
              className={cn(
                "cursor-pointer rounded-lg px-2.5 py-2 text-xs font-semibold transition-smooth",
                tab === "propose"
                  ? "bg-card text-primary shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Gửi giảng viên duyệt &amp; báo lớp
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("personal");
                setError(null);
              }}
              className={cn(
                "cursor-pointer rounded-lg px-2.5 py-2 text-xs font-semibold transition-smooth",
                tab === "personal"
                  ? "bg-card text-primary shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Chỉ lưu lịch cá nhân
            </button>
          </div>
        ) : null}

        {isLecturer || tab === "propose" ? (
          <form onSubmit={handleSubmitNotice} className="space-y-3.5">
            {classSelector}

            {!isLecturer ? (
              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground">
                  Chọn giảng viên duyệt <span className="text-destructive">*</span>
                </label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    value={lecturerQuery}
                    onChange={(e) => setLecturerQuery(e.target.value)}
                    placeholder="Tìm tên giảng viên hoặc @username..."
                    className="pl-9"
                  />
                </div>
                <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-border bg-muted/20 p-1.5 beautiful-scrollbar">
                  {loadingLecturers ? (
                    <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
                      <Loader2 className="size-3.5 animate-spin" />
                      Đang tìm giảng viên...
                    </div>
                  ) : lecturers.length === 0 ? (
                    <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                      Không tìm thấy tài khoản giảng viên. Nếu giảng viên chưa
                      dùng UITSocial, hãy chọn tab{" "}
                      <button
                        type="button"
                        onClick={() => setTab("personal")}
                        className="cursor-pointer font-semibold text-primary underline"
                      >
                        Chỉ lưu lịch cá nhân
                      </button>
                      .
                    </p>
                  ) : (
                    lecturers.map((lec) => {
                      const active = selectedLecturerId === lec._id;
                      return (
                        <button
                          key={lec._id}
                          type="button"
                          onClick={() => setSelectedLecturerId(lec._id)}
                          className={cn(
                            "flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-smooth",
                            active
                              ? "bg-primary/10 ring-1 ring-primary/50"
                              : "hover:bg-muted/70",
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <UserAvatar
                              type="chat"
                              name={lec.fullName}
                              avatarUrl={lec.avatarUrl ?? undefined}
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-xs font-semibold text-foreground">
                                  {lec.fullName}
                                </span>
                                {lec.matchesClass ? (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                    <Sparkles className="size-2.5" aria-hidden="true" />
                                    Khớp môn học
                                  </span>
                                ) : null}
                              </div>
                              {lec.username ? (
                                <p className="truncate text-[11px] text-muted-foreground">
                                  @{lec.username}
                                </p>
                              ) : null}
                            </div>
                          </div>
                          {active ? (
                            <Check
                              className="size-4 shrink-0 text-primary"
                              aria-hidden="true"
                            />
                          ) : null}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            ) : null}

            {/* Cancel Date & Periods */}
            <div className="space-y-2 rounded-xl border border-border bg-card p-3">
              <div className="space-y-1">
                <label
                  htmlFor="notice-cancel-date"
                  className="text-xs font-semibold text-foreground"
                >
                  Ngày nghỉ học
                </label>
                <Input
                  id="notice-cancel-date"
                  type="date"
                  value={cancelDate}
                  onChange={(e) => setCancelDate(e.target.value)}
                />
              </div>

              {cancelDate ? (
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="notice-cancel-start"
                      className="text-[11px] font-medium text-muted-foreground"
                    >
                      Từ tiết
                    </label>
                    <select
                      id="notice-cancel-start"
                      value={cancelStartPeriod}
                      onChange={(e) =>
                        setCancelStartPeriod(Number(e.target.value))
                      }
                      className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-xs text-foreground outline-none focus-visible:border-ring dark:bg-muted/40"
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
                      htmlFor="notice-cancel-end"
                      className="text-[11px] font-medium text-muted-foreground"
                    >
                      Đến tiết
                    </label>
                    <select
                      id="notice-cancel-end"
                      value={cancelEndPeriod}
                      onChange={(e) => setCancelEndPeriod(Number(e.target.value))}
                      className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-xs text-foreground outline-none focus-visible:border-ring dark:bg-muted/40"
                    >
                      {UIT_PERIODS.map((p) => (
                        <option key={p.period} value={p.period}>
                          Tiết {p.period} ({p.end})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Optional Make-Up Section */}
            <div className="space-y-2.5 rounded-xl border border-border bg-card p-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-foreground">
                <input
                  type="checkbox"
                  checked={hasMakeup}
                  onChange={(e) => setHasMakeup(e.target.checked)}
                  className="size-4 rounded border-input accent-primary"
                />
                Có lịch học bù
              </label>

              {hasMakeup ? (
                <div className="space-y-2.5 pt-1">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label
                        htmlFor="notice-makeup-date"
                        className="text-[11px] font-medium text-muted-foreground"
                      >
                        Ngày học bù <span className="text-destructive">*</span>
                      </label>
                      <Input
                        id="notice-makeup-date"
                        type="date"
                        value={makeupDate}
                        onChange={(e) => setMakeupDate(e.target.value)}
                        required={hasMakeup}
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="notice-makeup-room"
                        className="text-[11px] font-medium text-muted-foreground"
                      >
                        Phòng học bù
                      </label>
                      <Input
                        id="notice-makeup-room"
                        value={makeupRoom}
                        onChange={(e) => setMakeupRoom(e.target.value)}
                        placeholder="B2.04"
                        maxLength={60}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label
                        htmlFor="notice-makeup-start"
                        className="text-[11px] font-medium text-muted-foreground"
                      >
                        Tiết bắt đầu
                      </label>
                      <select
                        id="notice-makeup-start"
                        value={makeupStartPeriod}
                        onChange={(e) =>
                          setMakeupStartPeriod(Number(e.target.value))
                        }
                        className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-xs text-foreground outline-none focus-visible:border-ring dark:bg-muted/40"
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
                        htmlFor="notice-makeup-end"
                        className="text-[11px] font-medium text-muted-foreground"
                      >
                        Tiết kết thúc
                      </label>
                      <select
                        id="notice-makeup-end"
                        value={makeupEndPeriod}
                        onChange={(e) =>
                          setMakeupEndPeriod(Number(e.target.value))
                        }
                        className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-xs text-foreground outline-none focus-visible:border-ring dark:bg-muted/40"
                      >
                        {UIT_PERIODS.map((p) => (
                          <option key={p.period} value={p.period}>
                            Tiết {p.period} ({p.end})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="space-y-1">
              <label
                htmlFor="notice-reason"
                className="text-xs font-semibold text-foreground"
              >
                Lý do / ghi chú
              </label>
              <textarea
                id="notice-reason"
                rows={2}
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="VD: Giảng viên đi công tác, dời sang thứ 7..."
                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/80 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 dark:bg-muted/40"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={wantPost}
                onChange={(e) => setWantPost(e.target.checked)}
                className="size-4 rounded border-input accent-primary"
              />
              {isLecturer
                ? "Đăng kèm bài viết lên bảng tin"
                : "Đăng kèm bài viết (sau khi giảng viên duyệt)"}
            </label>

            {error ? (
              <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                {error}
              </p>
            ) : null}

            <DialogFooter className="pt-1">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => onOpenChange(false)}
              >
                Hủy
              </Button>
              <Button type="submit" loading={submitting}>
                {isLecturer ? "Gửi thông báo cả lớp" : "Gửi giảng viên duyệt"}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <form onSubmit={handleSubmitPersonal} className="space-y-3.5">
            {classSelector}

            <p className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              Thay đổi này chỉ hiển thị trên thời khóa biểu của bạn và không gửi
              thông báo tới các bạn cùng lớp.
            </p>

            <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-border bg-muted/40 p-1">
              <button
                type="button"
                onClick={() => setPersonalType("cancel")}
                className={cn(
                  "cursor-pointer rounded-md py-1.5 text-xs font-semibold transition-smooth",
                  personalType === "cancel"
                    ? "bg-card text-destructive shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Nghỉ học
              </button>
              <button
                type="button"
                onClick={() => setPersonalType("makeup")}
                className={cn(
                  "cursor-pointer rounded-md py-1.5 text-xs font-semibold transition-smooth",
                  personalType === "makeup"
                    ? "bg-card text-amber-700 shadow-2xs dark:text-amber-300"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Học bù
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor="personal-date"
                  className="text-xs font-semibold text-foreground"
                >
                  Ngày <span className="text-destructive">*</span>
                </label>
                <Input
                  id="personal-date"
                  type="date"
                  value={personalDate}
                  onChange={(e) => setPersonalDate(e.target.value)}
                  required
                />
              </div>

              {personalType === "makeup" ? (
                <div className="space-y-1">
                  <label
                    htmlFor="personal-room"
                    className="text-xs font-semibold text-foreground"
                  >
                    Phòng học bù
                  </label>
                  <Input
                    id="personal-room"
                    value={personalRoom}
                    onChange={(e) => setPersonalRoom(e.target.value)}
                    placeholder="B2.04"
                    maxLength={60}
                  />
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label
                  htmlFor="personal-start"
                  className="text-xs font-semibold text-foreground"
                >
                  Tiết bắt đầu
                </label>
                <select
                  id="personal-start"
                  value={personalStartPeriod}
                  onChange={(e) =>
                    setPersonalStartPeriod(Number(e.target.value))
                  }
                  className="h-10 w-full rounded-lg border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring dark:bg-muted/40"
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
                  htmlFor="personal-end"
                  className="text-xs font-semibold text-foreground"
                >
                  Tiết kết thúc
                </label>
                <select
                  id="personal-end"
                  value={personalEndPeriod}
                  onChange={(e) => setPersonalEndPeriod(Number(e.target.value))}
                  className="h-10 w-full rounded-lg border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring dark:bg-muted/40"
                >
                  {UIT_PERIODS.map((p) => (
                    <option key={p.period} value={p.period}>
                      Tiết {p.period} ({p.end})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="personal-reason"
                className="text-xs font-semibold text-foreground"
              >
                Ghi chú
              </label>
              <textarea
                id="personal-reason"
                rows={2}
                maxLength={300}
                value={personalReason}
                onChange={(e) => setPersonalReason(e.target.value)}
                placeholder="Ghi chú cá nhân (không bắt buộc)..."
                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/80 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 dark:bg-muted/40"
              />
            </div>

            {error ? (
              <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                {error}
              </p>
            ) : null}

            <DialogFooter className="pt-1">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => onOpenChange(false)}
              >
                Hủy
              </Button>
              <Button type="submit" loading={submitting}>
                Lưu vào lịch cá nhân
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
