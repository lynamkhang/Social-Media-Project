import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Bell,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Lock,
  Megaphone,
  Plus,
  RefreshCw,
  Upload,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { scheduleService } from "@/services/scheduleService";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import {
  addDaysToDateStr,
  downloadSampleScheduleCsv,
  formatDateDMY,
  formatDateShortDM,
  getMondayOfWeek,
  getTodayDateStr,
  type FreeSlotsResponse,
  type GetScheduleResponse,
  type ScheduleEntry,
  type ScheduleNotice,
  type ScheduleOverride,
  type ScheduleUserSummary,
  type ScheduleVisibility,
} from "@/types/schedule";
import { cn, extractApiErrorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScheduleGrid } from "@/components/schedule/ScheduleGrid";
import { ScheduleImportModal } from "@/components/schedule/ScheduleImportModal";
import { ScheduleEntryModal } from "@/components/schedule/ScheduleEntryModal";
import { ScheduleDetailModal } from "@/components/schedule/ScheduleDetailModal";
import { ScheduleNoticeModal } from "@/components/schedule/ScheduleNoticeModal";
import { FreeSlotsPanel } from "@/components/schedule/FreeSlotsPanel";

const VISIBILITY_OPTIONS: { value: ScheduleVisibility; label: string }[] = [
  { value: "friends_summary", label: "Bạn bè — tóm tắt" },
  { value: "friends_full", label: "Bạn bè — đầy đủ" },
  { value: "private", label: "Riêng tư" },
];

const computeInitialWeekStart = (entries: ScheduleEntry[]): string => {
  const today = getTodayDateStr();
  const starts = entries
    .map((e) => e.startDate)
    .filter((d): d is string => Boolean(d))
    .sort();
  const ends = entries
    .map((e) => e.endDate)
    .filter((d): d is string => Boolean(d))
    .sort();
  const minStart = starts[0];
  const maxEnd = ends[ends.length - 1] ?? starts[starts.length - 1];
  if (minStart && (today < minStart || (maxEnd && today > maxEnd))) {
    return getMondayOfWeek(minStart);
  }
  return getMondayOfWeek(today);
};

const getUserLabel = (ref: ScheduleUserSummary | string): string =>
  typeof ref === "string" ? "" : ref.fullName || "";

const formatPeriodSpan = (start: number | null, end: number | null): string => {
  if (!start || !end) return "";
  return start === end ? `Tiết ${start}` : `Tiết ${start}–${end}`;
};

const formatNoticeDetails = (notice: ScheduleNotice): string => {
  const parts: string[] = [];
  if (notice.cancelDate) {
    const p = formatPeriodSpan(
      notice.cancelStartPeriod,
      notice.cancelEndPeriod,
    );
    parts.push(`Nghỉ ${formatDateDMY(notice.cancelDate)}${p ? ` (${p})` : ""}`);
  }
  if (notice.makeup?.date) {
    const p = formatPeriodSpan(
      notice.makeup.startPeriod,
      notice.makeup.endPeriod,
    );
    const room = notice.makeup.room ? `, phòng ${notice.makeup.room}` : "";
    parts.push(
      `Học bù ${formatDateDMY(notice.makeup.date)} (${p}${room})`,
    );
  }
  return parts.join(" • ");
};

const ScheduleSkeleton = () => (
  <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Skeleton className="h-9 w-56" />
      <div className="flex gap-2">
        <Skeleton className="h-9 w-28" />
        <Skeleton className="h-9 w-28" />
        <Skeleton className="h-9 w-36" />
      </div>
    </div>
    <Card className="p-4">
      <div className="grid grid-cols-8 gap-2">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-10" />
        ))}
      </div>
      <div className="mt-3 space-y-2">
        {Array.from({ length: 7 }).map((_, i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
    </Card>
  </div>
);

const SchedulePage = () => {
  const user = useAuthStore((s) => s.user);
  const isLecturer = user?.role === "lecturer";

  const [data, setData] = useState<GetScheduleResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<"semester" | "week">("semester");
  const [weekStart, setWeekStart] = useState<string>(() =>
    getMondayOfWeek(getTodayDateStr()),
  );
  const [freeSlotsOpen, setFreeSlotsOpen] = useState(false);
  const [freeSlots, setFreeSlots] = useState<FreeSlotsResponse | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [entryModal, setEntryModal] = useState<{
    open: boolean;
    mode: "create" | "edit";
    entry: ScheduleEntry | null;
    dayOfWeek?: number;
    startPeriod?: number;
  }>({ open: false, mode: "create", entry: null });
  const [detailEntry, setDetailEntry] = useState<ScheduleEntry | null>(null);
  const [noticeModal, setNoticeModal] = useState<{
    open: boolean;
    entry: ScheduleEntry | null;
  }>({ open: false, entry: null });

  const [rejectTarget, setRejectTarget] = useState<ScheduleNotice | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [unmatchedOverride, setUnmatchedOverride] =
    useState<ScheduleOverride | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [savingVisibility, setSavingVisibility] = useState(false);

  const fetchSchedule = useCallback(
    async (semester?: string, options?: { syncWeek?: boolean }) => {
      setLoading(true);
      setError(null);
      try {
        const res = await scheduleService.getSchedule(semester);
        setData(res);
        if (options?.syncWeek) {
          setWeekStart(computeInitialWeekStart(res.entries));
        }
        return res;
      } catch (err) {
        const msg = extractApiErrorMessage(err, "Không thể tải thời khóa biểu.");
        setError(msg);
        toast.error(msg);
        return null;
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void fetchSchedule();
  }, [fetchSchedule]);

  const entries = useMemo(() => data?.entries ?? [], [data?.entries]);
  const overrides = useMemo(() => data?.overrides ?? [], [data?.overrides]);
  const pendingNotices = useMemo(
    () => data?.pendingNotices ?? [],
    [data?.pendingNotices],
  );
  const myPendingProposals = useMemo(
    () => data?.myPendingProposals ?? [],
    [data?.myPendingProposals],
  );
  const pendingApprovals = useMemo(
    () => data?.pendingApprovals ?? [],
    [data?.pendingApprovals],
  );
  const semesters = useMemo(() => data?.semesters ?? [], [data?.semesters]);
  const activeSemester = data?.activeSemester ?? null;
  const visibility: ScheduleVisibility =
    data?.scheduleVisibility ?? user?.scheduleVisibility ?? "friends_summary";

  const semesterDateSummary = useMemo(() => {
    if (!activeSemester) return null;
    const starts = entries
      .map((e) => e.startDate)
      .filter((d): d is string => Boolean(d))
      .sort();
    const ends = entries
      .map((e) => e.endDate)
      .filter((d): d is string => Boolean(d))
      .sort();
    const minStart = starts[0];
    const maxEnd = ends[ends.length - 1];
    const datePart =
      minStart && maxEnd
        ? ` · ${formatDateDMY(minStart)} – ${formatDateDMY(maxEnd)}`
        : "";
    return `${activeSemester} · ${entries.length} lớp${datePart}`;
  }, [activeSemester, entries]);

  const handleSemesterChange = (nextSemester: string) => {
    if (!nextSemester || nextSemester === activeSemester) return;
    setFreeSlots(null);
    void fetchSchedule(nextSemester, { syncWeek: viewMode === "week" });
  };

  const handleViewModeChange = (nextMode: "semester" | "week") => {
    if (nextMode === viewMode) return;
    if (nextMode === "week") {
      setWeekStart(computeInitialWeekStart(entries));
    }
    setViewMode(nextMode);
  };

  const handleVisibilityChange = async (next: ScheduleVisibility) => {
    if (savingVisibility || next === visibility) return;
    setSavingVisibility(true);
    try {
      const updated = await scheduleService.updateVisibility(next);
      setData((prev) =>
        prev ? { ...prev, scheduleVisibility: updated } : prev,
      );
      const currentUser = useAuthStore.getState().user;
      if (currentUser) {
        useAuthStore
          .getState()
          .setUser({ ...currentUser, scheduleVisibility: updated });
      }
      toast.success("Đã cập nhật quyền riêng tư thời khóa biểu.");
    } catch (err) {
      toast.error(
        extractApiErrorMessage(err, "Không thể cập nhật quyền riêng tư."),
      );
    } finally {
      setSavingVisibility(false);
    }
  };

  const handleToggleFreeSlots = () => {
    setFreeSlotsOpen((prev) => {
      const next = !prev;
      if (next) {
        const friendStore = useFriendStore.getState();
        if (friendStore.friends.length === 0 && !friendStore.friendsLoading) {
          void friendStore.fetchFriends();
        }
        const chatStore = useChatStore.getState();
        if (chatStore.conversations.length === 0 && !chatStore.convoLoading) {
          void chatStore.fetchConversations();
        }
      }
      return next;
    });
  };

  const handleApproveNotice = async (noticeId: string) => {
    if (busyActionId) return;
    setBusyActionId(noticeId);
    try {
      await scheduleService.approveNotice(noticeId);
      toast.success("Đã duyệt và gửi thông báo tới cả lớp.");
      await fetchSchedule(activeSemester ?? undefined);
    } catch (err) {
      toast.error(extractApiErrorMessage(err, "Không thể duyệt thông báo."));
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRejectNotice = async () => {
    if (!rejectTarget || busyActionId) return;
    setBusyActionId(rejectTarget._id);
    try {
      await scheduleService.rejectNotice(
        rejectTarget._id,
        rejectNote.trim() || undefined,
      );
      toast.success("Đã từ chối đề xuất lịch học.");
      setRejectTarget(null);
      setRejectNote("");
      await fetchSchedule(activeSemester ?? undefined);
    } catch (err) {
      toast.error(extractApiErrorMessage(err, "Không thể từ chối đề xuất."));
    } finally {
      setBusyActionId(null);
    }
  };

  const handleApplyNotice = async (noticeId: string) => {
    if (busyActionId) return;
    setBusyActionId(noticeId);
    try {
      await scheduleService.applyNotice(noticeId);
      setFreeSlots(null);
      toast.success("Đã áp dụng thay đổi vào thời khóa biểu của bạn.");
      await fetchSchedule(activeSemester ?? undefined);
    } catch (err) {
      toast.error(
        extractApiErrorMessage(err, "Không thể áp dụng thông báo lịch học."),
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const handleDismissNotice = async (noticeId: string) => {
    if (busyActionId) return;
    setBusyActionId(noticeId);
    try {
      await scheduleService.dismissNotice(noticeId);
      setData((prev) =>
        prev
          ? {
              ...prev,
              pendingNotices: prev.pendingNotices.filter(
                (n) => n._id !== noticeId,
              ),
            }
          : prev,
      );
      toast.success("Đã bỏ qua thông báo này.");
    } catch (err) {
      toast.error(extractApiErrorMessage(err, "Không thể bỏ qua thông báo."));
    } finally {
      setBusyActionId(null);
    }
  };

  const handleDeleteOverride = async (overrideId: string) => {
    if (busyActionId) return;
    setBusyActionId(overrideId);
    try {
      await scheduleService.deleteOverride(overrideId);
      setData((prev) =>
        prev
          ? {
              ...prev,
              overrides: prev.overrides.filter((o) => o._id !== overrideId),
            }
          : prev,
      );
      setFreeSlots(null);
      setUnmatchedOverride(null);
      toast.success("Đã hoàn tác thay đổi nghỉ / học bù.");
    } catch (err) {
      toast.error(
        extractApiErrorMessage(err, "Không thể hoàn tác thay đổi này."),
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const hasChangesStrip =
    pendingApprovals.length > 0 ||
    pendingNotices.length > 0 ||
    myPendingProposals.length > 0 ||
    overrides.length > 0;

  const todayWeekStart = getMondayOfWeek(getTodayDateStr());
  const weekEndStr = addDaysToDateStr(weekStart, 6);

  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 px-3 py-4 sm:px-5 sm:py-5">
      {/* Header & Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-soft)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <CalendarDays className="size-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
                  Lịch học UIT
                </h1>
                <p className="text-xs text-muted-foreground">
                  {viewMode === "semester" && semesterDateSummary
                    ? semesterDateSummary
                    : "Khung 11 tiết UIT · Nhấn vào ô trống để thêm môn hoặc chọn môn để xem bạn cùng lớp"}
                </p>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => setImportOpen(true)}
            >
              <Upload className="size-3.5" aria-hidden="true" />
              Nhập lịch
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setEntryModal({
                  open: true,
                  mode: "create",
                  entry: null,
                })
              }
            >
              <Plus className="size-3.5" aria-hidden="true" />
              Thêm môn
            </Button>
            <Button
              type="button"
              variant={freeSlotsOpen || freeSlots ? "secondary" : "outline"}
              size="sm"
              disabled={!activeSemester}
              title={
                activeSemester
                  ? "Tìm khung giờ rảnh chung với bạn bè hoặc nhóm chat"
                  : "Hãy nhập lịch học kỳ trước khi tìm giờ rảnh chung"
              }
              onClick={handleToggleFreeSlots}
            >
              <Users className="size-3.5" aria-hidden="true" />
              Tìm giờ rảnh chung
            </Button>
            {isLecturer ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setNoticeModal({ open: true, entry: null })}
              >
                <Megaphone className="size-3.5" aria-hidden="true" />
                Báo nghỉ / Học bù
              </Button>
            ) : null}
          </div>
        </div>

        {/* Controls Bar: Semester, View Mode, Privacy */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border pt-3">
          <div className="flex flex-wrap items-center gap-2">
            {semesters.length > 0 ? (
              <select
                aria-label="Chọn học kỳ"
                value={activeSemester ?? ""}
                onChange={(e) => handleSemesterChange(e.target.value)}
                className="h-8 rounded-lg border border-input bg-background px-2.5 text-xs font-semibold text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
              >
                {semesters.map((sem) => (
                  <option key={sem} value={sem}>
                    {sem}
                  </option>
                ))}
              </select>
            ) : null}

            <div
              role="group"
              aria-label="Chế độ xem lịch"
              className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5"
            >
              <button
                type="button"
                onClick={() => handleViewModeChange("semester")}
                aria-pressed={viewMode === "semester"}
                className={cn(
                  "cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition-smooth",
                  viewMode === "semester"
                    ? "bg-card text-primary shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Toàn học kỳ
              </button>
              <button
                type="button"
                onClick={() => handleViewModeChange("week")}
                aria-pressed={viewMode === "week"}
                className={cn(
                  "cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition-smooth",
                  viewMode === "week"
                    ? "bg-card text-primary shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Theo tuần
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <Lock
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <select
              aria-label="Quyền riêng tư thời khóa biểu"
              value={visibility}
              disabled={savingVisibility}
              onChange={(e) =>
                void handleVisibilityChange(
                  e.target.value as ScheduleVisibility,
                )
              }
              className="h-8 rounded-lg border border-input bg-background px-2.5 text-xs font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50"
            >
              {VISIBILITY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Collapsible Free-Slots Panel */}
      {activeSemester ? (
        <FreeSlotsPanel
          open={freeSlotsOpen}
          onClose={() => setFreeSlotsOpen(false)}
          semester={activeSemester}
          viewMode={viewMode}
          weekStart={weekStart}
          freeSlots={freeSlots}
          onChangeFreeSlots={setFreeSlots}
        />
      ) : null}

      {/* Compact Active Free-Slots Banner when Panel is Collapsed */}
      {!freeSlotsOpen && freeSlots ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-900 dark:text-emerald-200">
          <span className="flex items-center gap-1.5 font-medium">
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            Đang hiển thị lớp phủ giờ rảnh chung ({freeSlots.participants.length}{" "}
            người)
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setFreeSlotsOpen(true)}
            >
              Chi tiết
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setFreeSlots(null)}
            >
              Tắt lớp phủ
            </Button>
          </div>
        </div>
      ) : null}

      {/* Schedule Notices & Applied Overrides Bar */}
      {hasChangesStrip ? (
        <Card className="space-y-3 p-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <Bell className="size-3.5 text-primary" aria-hidden="true" />
            <span>Thông báo nghỉ / học bù</span>
          </div>

          {/* Lecturer Approval Queue */}
          {pendingApprovals.length > 0 ? (
            <div className="space-y-2">
              {pendingApprovals.map((notice) => (
                <div
                  key={notice._id}
                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">
                        Chờ duyệt
                      </span>
                      <span className="font-semibold text-foreground">
                        {notice.classCode}
                      </span>
                      {getUserLabel(notice.authorId) ? (
                        <span className="text-muted-foreground">
                          · Đề xuất bởi {getUserLabel(notice.authorId)}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 font-medium text-foreground">
                      {formatNoticeDetails(notice)}
                    </p>
                    {notice.reason ? (
                      <p className="mt-0.5 text-muted-foreground">
                        Lý do: {notice.reason}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      loading={busyActionId === notice._id}
                      onClick={() => handleApproveNotice(notice._id)}
                    >
                      <Check className="size-3" aria-hidden="true" />
                      Duyệt &amp; gửi lớp
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={busyActionId === notice._id}
                      onClick={() => {
                        setRejectTarget(notice);
                        setRejectNote("");
                      }}
                    >
                      Từ chối
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* Approved Notices for Enrolled Students */}
          {pendingNotices.length > 0 ? (
            <div className="space-y-2">
              {pendingNotices.map((notice) => (
                <div
                  key={notice._id}
                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/8 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        GV xác nhận
                      </span>
                      <span className="font-semibold text-foreground">
                        {notice.classCode} — {notice.courseName}
                      </span>
                      {getUserLabel(notice.lecturerId) ? (
                        <span className="text-muted-foreground">
                          · GV: {getUserLabel(notice.lecturerId)}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 font-medium text-foreground">
                      {formatNoticeDetails(notice)}
                    </p>
                    {notice.reason ? (
                      <p className="mt-0.5 text-muted-foreground">
                        Lý do: {notice.reason}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      loading={busyActionId === notice._id}
                      onClick={() => handleApplyNotice(notice._id)}
                    >
                      Áp dụng vào lịch
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={busyActionId === notice._id}
                      onClick={() => handleDismissNotice(notice._id)}
                    >
                      Bỏ qua
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* Student's Own Pending Proposals */}
          {myPendingProposals.length > 0 ? (
            <div className="space-y-1.5">
              {myPendingProposals.map((notice) => (
                <div
                  key={notice._id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/35 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-foreground">
                      {notice.classCode}
                    </span>
                    <span className="text-muted-foreground">
                      {" "}
                      · {formatNoticeDetails(notice)}
                      {getUserLabel(notice.lecturerId)
                        ? ` · Gửi ${getUserLabel(notice.lecturerId)}`
                        : ""}
                    </span>
                  </div>
                  <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                    Chờ giảng viên duyệt
                  </span>
                </div>
              ))}
            </div>
          ) : null}

          {/* Applied Overrides Chips */}
          {overrides.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {overrides.map((ov) => (
                <span
                  key={ov._id}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border py-1 pr-1.5 pl-2.5 text-[11px] font-medium",
                    ov.type === "cancel"
                      ? "border-destructive/35 bg-destructive/10 text-destructive"
                      : "border-amber-500/40 bg-amber-500/12 text-amber-900 dark:text-amber-200",
                  )}
                >
                  <span className="font-bold">
                    {ov.type === "cancel" ? "Nghỉ" : "Học bù"}
                  </span>
                  <span>{ov.classCode}</span>
                  <span className="tabular-nums opacity-85">
                    {formatDateShortDM(ov.date)} (T{ov.startPeriod}
                    {ov.endPeriod !== ov.startPeriod ? `–${ov.endPeriod}` : ""})
                  </span>
                  <button
                    type="button"
                    aria-label={`Hoàn tác ${ov.classCode} ngày ${formatDateDMY(ov.date)}`}
                    disabled={busyActionId === ov._id}
                    onClick={() => handleDeleteOverride(ov._id)}
                    className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full hover:bg-black/10 disabled:opacity-50 dark:hover:bg-white/15"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
        </Card>
      ) : null}

      {/* Week Navigation Bar */}
      {viewMode === "week" && !loading && entries.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 shadow-[var(--shadow-soft)]">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setWeekStart((w) => addDaysToDateStr(w, -7))}
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
            Tuần trước
          </Button>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="text-sm font-semibold tabular-nums text-foreground">
              Tuần {formatDateShortDM(weekStart)} - {formatDateDMY(weekEndStr)}
            </span>
            <Button
              type="button"
              variant={weekStart === todayWeekStart ? "secondary" : "outline"}
              size="xs"
              onClick={() => setWeekStart(todayWeekStart)}
            >
              Về tuần này
            </Button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setWeekStart((w) => addDaysToDateStr(w, 7))}
          >
            Tuần sau
            <ChevronRight className="size-4" aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      {/* Main Grid / Loading / Error / Empty State */}
      {loading && !data ? (
        <ScheduleSkeleton />
      ) : error && !data ? (
        <EmptyState
          icon={<AlertCircle className="size-6 text-destructive" />}
          title="Không thể tải thời khóa biểu"
          description={error}
          action={
            <Button
              type="button"
              variant="outline"
              onClick={() => void fetchSchedule(activeSemester ?? undefined)}
            >
              <RefreshCw className="size-4" aria-hidden="true" />
              Thử lại
            </Button>
          }
        />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={<CalendarDays className="size-6 text-primary" />}
          title="Chưa có thời khóa biểu"
          description="Nhập trực tiếp file .ics từ UIT Portal, tải bảng CSV/XLSX của bạn, hoặc thêm từng môn học thủ công."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button type="button" onClick={() => setImportOpen(true)}>
                <Upload className="size-4" aria-hidden="true" />
                Nhập file .ics / .csv / .xlsx
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={downloadSampleScheduleCsv}
              >
                <Download className="size-4" aria-hidden="true" />
                Tải CSV mẫu
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  setEntryModal({
                    open: true,
                    mode: "create",
                    entry: null,
                  })
                }
              >
                <Plus className="size-4" aria-hidden="true" />
                Thêm môn thủ công
              </Button>
            </div>
          }
        />
      ) : (
        <div
          className={cn(
            "transition-opacity",
            loading && "pointer-events-none opacity-60",
          )}
        >
          <ScheduleGrid
            entries={entries}
            overrides={overrides}
            viewMode={viewMode}
            weekStart={weekStart}
            freeSlots={freeSlots}
            onEmptyCellClick={(dayOfWeek, period) =>
              setEntryModal({
                open: true,
                mode: "create",
                entry: null,
                dayOfWeek,
                startPeriod: period,
              })
            }
            onSelectEntry={(entry) => setDetailEntry(entry)}
            onSelectUnmatchedOverride={(ov) => setUnmatchedOverride(ov)}
          />
        </div>
      )}

      {/* Modals */}
      <ScheduleImportModal
        open={importOpen}
        onOpenChange={setImportOpen}
        defaultSemester={activeSemester}
        onImported={async (sem) => {
          setFreeSlots(null);
          await fetchSchedule(sem, { syncWeek: viewMode === "week" });
        }}
      />

      <ScheduleEntryModal
        open={entryModal.open}
        onOpenChange={(open) => setEntryModal((prev) => ({ ...prev, open }))}
        mode={entryModal.mode}
        entry={entryModal.entry}
        defaultSemester={activeSemester}
        prefillDayOfWeek={entryModal.dayOfWeek}
        prefillStartPeriod={entryModal.startPeriod}
        onSaved={async (saved) => {
          setFreeSlots(null);
          const refreshed = await fetchSchedule(saved.semester, {
            syncWeek: viewMode === "week",
          });
          if (detailEntry && detailEntry._id === saved._id) {
            const updated = refreshed?.entries.find((e) => e._id === saved._id);
            setDetailEntry(updated ?? null);
          }
        }}
      />

      <ScheduleDetailModal
        entry={detailEntry}
        open={Boolean(detailEntry)}
        onOpenChange={(open) => {
          if (!open) setDetailEntry(null);
        }}
        overrides={overrides}
        onEdit={(entry) => {
          setDetailEntry(null);
          setEntryModal({ open: true, mode: "edit", entry });
        }}
        onDeleted={async () => {
          setDetailEntry(null);
          setFreeSlots(null);
          const targetSem =
            entries.length <= 1 ? undefined : (activeSemester ?? undefined);
          await fetchSchedule(targetSem, { syncWeek: viewMode === "week" });
        }}
        onReportNotice={(entry) => {
          setDetailEntry(null);
          setNoticeModal({ open: true, entry });
        }}
        onDeleteOverride={handleDeleteOverride}
      />

      <ScheduleNoticeModal
        open={noticeModal.open}
        onOpenChange={(open) => setNoticeModal((prev) => ({ ...prev, open }))}
        entry={noticeModal.entry}
        semester={activeSemester}
        entries={entries}
        onCreated={async () => {
          setFreeSlots(null);
          await fetchSchedule(activeSemester ?? undefined);
        }}
      />

      {/* Reject Notice Dialog (Lecturer) */}
      <Dialog
        open={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open) setRejectTarget(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Từ chối đề xuất lịch học</DialogTitle>
            <DialogDescription>
              Đề xuất lớp {rejectTarget?.classCode} sẽ không được gửi tới sinh
              viên. Bạn có thể ghi chú lý do (không bắt buộc).
            </DialogDescription>
          </DialogHeader>
          <Input
            value={rejectNote}
            onChange={(e) => setRejectNote(e.target.value)}
            placeholder="Lý do từ chối (tối đa 200 ký tự)..."
            maxLength={200}
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={Boolean(busyActionId)}
              onClick={() => setRejectTarget(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              loading={busyActionId === rejectTarget?._id}
              onClick={handleRejectNotice}
            >
              Xác nhận từ chối
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Remove Unmatched Make-Up Override Confirm */}
      <ConfirmDialog
        open={Boolean(unmatchedOverride)}
        onOpenChange={(open) => {
          if (!open) setUnmatchedOverride(null);
        }}
        title="Xóa buổi học bù cá nhân?"
        description={
          unmatchedOverride
            ? `Hủy lịch học bù ${unmatchedOverride.classCode} ngày ${formatDateDMY(unmatchedOverride.date)} (Tiết ${unmatchedOverride.startPeriod}–${unmatchedOverride.endPeriod}).`
            : ""
        }
        confirmLabel="Xóa buổi học bù"
        loading={busyActionId === unmatchedOverride?._id}
        onConfirm={() => {
          if (unmatchedOverride) {
            void handleDeleteOverride(unmatchedOverride._id);
          }
        }}
      />
    </div>
  );
};

export default SchedulePage;
