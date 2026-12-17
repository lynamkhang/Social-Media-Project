import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  Calendar,
  Clock,
  Hash,
  MapPin,
  Megaphone,
  MessageCircle,
  Pencil,
  Repeat,
  Trash2,
  User as UserIcon,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { scheduleService } from "@/services/scheduleService";
import { useChatStore } from "@/stores/useChatStore";
import {
  DAYS_OF_WEEK,
  UIT_PERIODS,
  formatDateDMY,
  type ClassmateItem,
  type ClassmatesResponse,
  type ScheduleEntry,
  type ScheduleOverride,
} from "@/types/schedule";
import { cn, extractApiErrorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import UserAvatar from "@/components/profile/UserAvatar";

interface ScheduleDetailModalProps {
  entry: ScheduleEntry | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  overrides: ScheduleOverride[];
  onEdit: (entry: ScheduleEntry) => void;
  onDeleted: (entryId: string) => void | Promise<void>;
  onReportNotice: (entry: ScheduleEntry) => void;
  onDeleteOverride: (overrideId: string) => Promise<void>;
}

const getDayLabel = (day: number) =>
  DAYS_OF_WEEK.find((d) => d.day === day)?.label ?? `Thứ ${day}`;

const getDayShort = (day: number) =>
  DAYS_OF_WEEK.find((d) => d.day === day)?.shortLabel ?? `T${day}`;

const formatPeriodTime = (startPeriod: number, endPeriod: number) => {
  const s = UIT_PERIODS.find((p) => p.period === startPeriod)?.start ?? "";
  const e = UIT_PERIODS.find((p) => p.period === endPeriod)?.end ?? "";
  const range =
    startPeriod === endPeriod
      ? `Tiết ${startPeriod}`
      : `Tiết ${startPeriod}–${endPeriod}`;
  return s && e ? `${range} (${s}–${e})` : range;
};

export function ScheduleDetailModal({
  entry,
  open,
  onOpenChange,
  overrides,
  onEdit,
  onDeleted,
  onReportNotice,
  onDeleteOverride,
}: ScheduleDetailModalProps) {
  const navigate = useNavigate();
  const [classmates, setClassmates] = useState<ClassmatesResponse | null>(null);
  const [loadingClassmates, setLoadingClassmates] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [removingOverrideId, setRemovingOverrideId] = useState<string | null>(
    null,
  );

  useEffect(() => {
    if (!open || !entry) return;
    let cancelled = false;
    setLoadingClassmates(true);
    setClassmates(null);
    void scheduleService
      .getClassmates({
        classCode: entry.classCode,
        semester: entry.semester,
        courseCode: entry.courseCode,
      })
      .then((res) => {
        if (!cancelled) setClassmates(res);
      })
      .catch(() => {
        if (!cancelled) {
          setClassmates({ exactClassFriends: [], sameCourseFriends: [] });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingClassmates(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, entry]);

  const classOverrides = useMemo(() => {
    if (!entry) return [];
    const target = entry.classCode.toUpperCase();
    return overrides.filter((o) => o.classCode.toUpperCase() === target);
  }, [entry, overrides]);

  if (!entry) return null;

  const handleOpenChat = (item: ClassmateItem) => {
    const opened = useChatStore.getState().openDirectChat({
      _id: item._id,
      username: item.username,
      fullName: item.fullName,
      avatarUrl: item.avatarUrl,
    });
    if (!opened) {
      onOpenChange(false);
      navigate("/chat");
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await scheduleService.deleteEntry(entry._id);
      toast.success(`Đã xóa lớp ${entry.classCode} khỏi thời khóa biểu.`);
      setConfirmDeleteOpen(false);
      onOpenChange(false);
      await onDeleted(entry._id);
    } catch (err) {
      toast.error(extractApiErrorMessage(err, "Không thể xóa lớp học."));
    } finally {
      setDeleting(false);
    }
  };

  const handleRemoveOverride = async (overrideId: string) => {
    if (removingOverrideId) return;
    setRemovingOverrideId(overrideId);
    try {
      await onDeleteOverride(overrideId);
    } finally {
      setRemovingOverrideId(null);
    }
  };

  const dateRangeText =
    entry.startDate && entry.endDate
      ? `${formatDateDMY(entry.startDate)} – ${formatDateDMY(entry.endDate)}`
      : entry.startDate
        ? `Từ ${formatDateDMY(entry.startDate)}`
        : entry.endDate
          ? `Đến ${formatDateDMY(entry.endDate)}`
          : "Cả học kỳ";

  const exactList = classmates?.exactClassFriends ?? [];
  const sameCourseList = classmates?.sameCourseFriends ?? [];

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto beautiful-scrollbar">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-md bg-primary/12 px-2 py-0.5 text-xs font-semibold text-primary">
                {entry.classCode}
              </span>
              <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                {entry.courseCode}
              </span>
              <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                {entry.semester}
              </span>
              {entry.intervalWeeks === 2 ? (
                <span className="rounded-md bg-secondary px-2 py-0.5 text-xs font-semibold text-secondary-foreground">
                  Cách tuần
                </span>
              ) : null}
            </div>
            <DialogTitle className="mt-1">{entry.courseName}</DialogTitle>
            <DialogDescription>
              Chi tiết lịch học, thay đổi nghỉ/bù và bạn bè cùng môn.
            </DialogDescription>
          </DialogHeader>

          {/* Details List */}
          <div className="grid gap-2.5 rounded-xl border border-border bg-muted/30 p-3.5 text-sm sm:grid-cols-2">
            <div className="flex items-start gap-2.5">
              <Clock
                className="mt-0.5 size-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs text-muted-foreground">Thời gian</p>
                <p className="font-medium text-foreground">
                  {getDayLabel(entry.dayOfWeek)} ·{" "}
                  {formatPeriodTime(entry.startPeriod, entry.endPeriod)}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <MapPin
                className="mt-0.5 size-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs text-muted-foreground">Phòng học</p>
                <p className="font-medium text-foreground">
                  {entry.room || "Chưa cập nhật"}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <UserIcon
                className="mt-0.5 size-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs text-muted-foreground">Giảng viên</p>
                <p className="font-medium text-foreground">
                  {entry.lecturer || "Chưa cập nhật"}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Calendar
                className="mt-0.5 size-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs text-muted-foreground">Khoảng ngày</p>
                <p className="font-medium tabular-nums text-foreground">
                  {dateRangeText}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 sm:col-span-2">
              <Repeat
                className="mt-0.5 size-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs text-muted-foreground">Chu kỳ học</p>
                <p className="font-medium text-foreground">
                  {entry.intervalWeeks === 2
                    ? "Cách tuần (2 tuần/lần)"
                    : "Hàng tuần"}
                </p>
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onEdit(entry)}
            >
              <Pencil className="size-3.5" aria-hidden="true" />
              Sửa
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setConfirmDeleteOpen(true)}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              Xóa
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onReportNotice(entry)}
            >
              <Megaphone className="size-3.5" aria-hidden="true" />
              Báo nghỉ / Học bù
            </Button>
            <Button type="button" variant="outline" size="sm" asChild>
              <Link
                to={`/?tag=${encodeURIComponent(entry.courseCode)}`}
                onClick={() => onOpenChange(false)}
              >
                <Hash className="size-3.5" aria-hidden="true" />
                Xem thảo luận #{entry.courseCode}
              </Link>
            </Button>
          </div>

          {/* Applied Overrides */}
          {classOverrides.length > 0 ? (
            <div className="space-y-2 border-t border-border pt-3">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Thay đổi đã áp dụng ({classOverrides.length})
              </h4>
              <div className="space-y-1.5">
                {classOverrides.map((ov) => (
                  <div
                    key={ov._id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 text-[10px] font-bold uppercase",
                            ov.type === "cancel"
                              ? "bg-destructive/15 text-destructive"
                              : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
                          )}
                        >
                          {ov.type === "cancel" ? "Nghỉ" : "Học bù"}
                        </span>
                        <span className="font-semibold tabular-nums text-foreground">
                          {formatDateDMY(ov.date)}
                        </span>
                        <span className="text-muted-foreground">
                          · Tiết {ov.startPeriod}
                          {ov.endPeriod !== ov.startPeriod
                            ? `–${ov.endPeriod}`
                            : ""}
                          {ov.room ? ` · ${ov.room}` : ""}
                        </span>
                      </div>
                      {ov.reason ? (
                        <p className="mt-0.5 truncate text-muted-foreground">
                          {ov.reason}
                        </p>
                      ) : null}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Hủy thay đổi này"
                      loading={removingOverrideId === ov._id}
                      onClick={() => handleRemoveOverride(ov._id)}
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Classmates Section */}
          <div className="space-y-3 border-t border-border pt-3">
            <div className="flex items-center gap-2">
              <Users className="size-4 text-primary" aria-hidden="true" />
              <h4 className="text-sm font-semibold text-foreground">
                Bạn bè học cùng
              </h4>
            </div>

            {loadingClassmates ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  <Skeleton className="size-8 rounded-full" />
                  <Skeleton className="h-4 w-40" />
                </div>
                <div className="flex items-center gap-2.5">
                  <Skeleton className="size-8 rounded-full" />
                  <Skeleton className="h-4 w-32" />
                </div>
              </div>
            ) : exactList.length === 0 && sameCourseList.length === 0 ? (
              <p className="rounded-lg bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
                Chưa có bạn bè nào chia sẻ lịch học lớp {entry.classCode} hoặc
                môn {entry.courseCode} trong học kỳ {entry.semester}.
              </p>
            ) : (
              <div className="space-y-3">
                {exactList.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-muted-foreground">
                      Bạn bè cùng lớp ({exactList.length})
                    </p>
                    <div className="space-y-1.5">
                      {exactList.map((item) => (
                        <div
                          key={item._id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-2"
                        >
                          <Link
                            to={`/profile/${item.username || item._id}`}
                            onClick={() => onOpenChange(false)}
                            className="flex min-w-0 flex-1 items-center gap-2.5"
                          >
                            <UserAvatar
                              type="chat"
                              name={item.fullName}
                              avatarUrl={item.avatarUrl ?? undefined}
                            />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-foreground hover:underline">
                                {item.fullName}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {item.username ? `@${item.username}` : ""}
                                {item.room
                                  ? `${item.username ? " · " : ""}Phòng ${item.room}`
                                  : ""}
                              </p>
                            </div>
                          </Link>
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => handleOpenChat(item)}
                          >
                            <MessageCircle className="size-3.5" aria-hidden="true" />
                            Nhắn tin
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {sameCourseList.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-muted-foreground">
                      Bạn bè cùng môn ({sameCourseList.length})
                    </p>
                    <div className="space-y-1.5">
                      {sameCourseList.map((item) => (
                        <div
                          key={item._id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-2"
                        >
                          <Link
                            to={`/profile/${item.username || item._id}`}
                            onClick={() => onOpenChange(false)}
                            className="flex min-w-0 flex-1 items-center gap-2.5"
                          >
                            <UserAvatar
                              type="chat"
                              name={item.fullName}
                              avatarUrl={item.avatarUrl ?? undefined}
                            />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-foreground hover:underline">
                                {item.fullName}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {item.classCode} · {getDayShort(item.dayOfWeek)}{" "}
                                Tiết {item.startPeriod}
                                {item.endPeriod !== item.startPeriod
                                  ? `–${item.endPeriod}`
                                  : ""}
                                {item.room ? ` · ${item.room}` : ""}
                              </p>
                            </div>
                          </Link>
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => handleOpenChat(item)}
                          >
                            <MessageCircle className="size-3.5" aria-hidden="true" />
                            Nhắn tin
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title="Xóa lớp khỏi thời khóa biểu?"
        description={`Lớp ${entry.classCode} (${entry.courseName}) sẽ bị xóa khỏi học kỳ ${entry.semester}.`}
        confirmLabel="Xóa lớp"
        loading={deleting}
        onConfirm={handleDelete}
      />
    </>
  );
}
