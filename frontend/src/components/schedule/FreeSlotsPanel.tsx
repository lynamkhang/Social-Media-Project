import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Clock,
  Info,
  MessageSquare,
  Search,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { scheduleService } from "@/services/scheduleService";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import {
  DAYS_OF_WEEK,
  UIT_PERIODS,
  addDaysToDateStr,
  formatDateDMY,
  formatDateShortDM,
  type FreeSlotsResponse,
} from "@/types/schedule";
import { cn, extractApiErrorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import UserAvatar from "@/components/profile/UserAvatar";

interface FreeSlotsPanelProps {
  open: boolean;
  onClose: () => void;
  semester: string;
  viewMode: "semester" | "week";
  weekStart: string;
  freeSlots: FreeSlotsResponse | null;
  onChangeFreeSlots: (result: FreeSlotsResponse | null) => void;
}

interface FreeWindow {
  day: number;
  dayLabel: string;
  startPeriod: number;
  endPeriod: number;
  startTime: string;
  endTime: string;
  length: number;
}

const MAX_FRIENDS = 15;

const extractFreeWindows = (result: FreeSlotsResponse | null): FreeWindow[] => {
  if (!result) return [];
  const windows: FreeWindow[] = [];
  for (const { day, label } of DAYS_OF_WEEK) {
    const dayGrid = result.grid?.[day];
    if (!dayGrid) continue;
    let start: number | null = null;
    for (let p = 1; p <= 12; p++) {
      const isFree = p <= 11 && Boolean(dayGrid[p]?.allFree);
      if (isFree && start === null) {
        start = p;
      } else if (!isFree && start !== null) {
        const end = p - 1;
        const startTime =
          UIT_PERIODS.find((item) => item.period === start)?.start ?? "";
        const endTime =
          UIT_PERIODS.find((item) => item.period === end)?.end ?? "";
        windows.push({
          day,
          dayLabel: label,
          startPeriod: start,
          endPeriod: end,
          startTime,
          endTime,
          length: end - start + 1,
        });
        start = null;
      }
    }
  }
  return windows.sort(
    (a, b) =>
      b.length - a.length || a.day - b.day || a.startPeriod - b.startPeriod,
  );
};

export function FreeSlotsPanel({
  open,
  onClose,
  semester,
  viewMode,
  weekStart,
  freeSlots,
  onChangeFreeSlots,
}: FreeSlotsPanelProps) {
  const friends = useFriendStore((s) => s.friends);
  const friendsLoading = useFriendStore((s) => s.friendsLoading);
  const conversations = useChatStore((s) => s.conversations);

  const [sourceTab, setSourceTab] = useState<"friends" | "group">("friends");
  const [search, setSearch] = useState("");
  const [selectedFriendIds, setSelectedFriendIds] = useState<string[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [loading, setLoading] = useState(false);

  const activeQueryRef = useRef<{
    source: "friends" | "group";
    friendIds: string[];
    conversationId: string;
  } | null>(null);

  const groupChats = useMemo(
    () => conversations.filter((c) => c.type === "group"),
    [conversations],
  );

  const filteredFriends = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return friends;
    return friends.filter(
      (f) =>
        f.fullName.toLowerCase().includes(q) ||
        (f.username && f.username.toLowerCase().includes(q)),
    );
  }, [friends, search]);

  const topWindows = useMemo(
    () => extractFreeWindows(freeSlots).slice(0, 8),
    [freeSlots],
  );

  // Re-sync active overlay automatically when semester or week changes
  useEffect(() => {
    const active = activeQueryRef.current;
    if (!active || !freeSlots || !semester) return;
    const expectedWeek = viewMode === "week" ? weekStart : null;
    if (freeSlots.semester === semester && freeSlots.weekStart === expectedWeek) {
      return;
    }

    let cancelled = false;
    setLoading(true);
    void scheduleService
      .getFreeSlots({
        semester,
        weekStart: expectedWeek ?? undefined,
        friendIds: active.source === "friends" ? active.friendIds : undefined,
        conversationId:
          active.source === "group" ? active.conversationId : undefined,
      })
      .then((res) => {
        if (!cancelled) onChangeFreeSlots(res);
      })
      .catch(() => {
        if (!cancelled) {
          activeQueryRef.current = null;
          onChangeFreeSlots(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [semester, viewMode, weekStart, freeSlots, onChangeFreeSlots]);

  const toggleFriend = (id: string) => {
    setSelectedFriendIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= MAX_FRIENDS) {
        toast.warning(`Chỉ có thể chọn tối đa ${MAX_FRIENDS} người bạn.`);
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleFind = async () => {
    if (loading || !semester) return;
    if (sourceTab === "friends" && selectedFriendIds.length === 0) {
      toast.warning("Vui lòng chọn ít nhất 1 người bạn.");
      return;
    }
    if (sourceTab === "group" && !selectedGroupId) {
      toast.warning("Vui lòng chọn một nhóm chat.");
      return;
    }

    setLoading(true);
    try {
      const res = await scheduleService.getFreeSlots({
        semester,
        weekStart: viewMode === "week" ? weekStart : undefined,
        friendIds: sourceTab === "friends" ? selectedFriendIds : undefined,
        conversationId: sourceTab === "group" ? selectedGroupId : undefined,
      });
      activeQueryRef.current = {
        source: sourceTab,
        friendIds: selectedFriendIds,
        conversationId: selectedGroupId,
      };
      onChangeFreeSlots(res);
    } catch (err) {
      toast.error(extractApiErrorMessage(err, "Không thể tìm giờ rảnh chung."));
    } finally {
      setLoading(false);
    }
  };

  const handleClear = () => {
    activeQueryRef.current = null;
    onChangeFreeSlots(null);
  };

  if (!open) return null;

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
            <Users className="size-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Tìm giờ rảnh chung
            </h2>
            <p className="text-xs text-muted-foreground">
              {viewMode === "week"
                ? `Đang so sánh riêng tuần ${formatDateShortDM(weekStart)} – ${formatDateDMY(addDaysToDateStr(weekStart, 6))} (tính lịch nghỉ/bù)`
                : `Đang so sánh lịch cố định toàn học kỳ ${semester}`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {freeSlots ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClear}
            >
              Tắt lớp phủ
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Đóng bảng tìm giờ rảnh chung"
            onClick={onClose}
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Mode Switch */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-border bg-muted/40 p-1">
          <button
            type="button"
            onClick={() => setSourceTab("friends")}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-smooth",
              sourceTab === "friends"
                ? "bg-card text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Users className="size-3.5" aria-hidden="true" />
            Chọn bạn bè ({selectedFriendIds.length}/{MAX_FRIENDS})
          </button>
          <button
            type="button"
            onClick={() => setSourceTab("group")}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-smooth",
              sourceTab === "group"
                ? "bg-card text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <MessageSquare className="size-3.5" aria-hidden="true" />
            Theo nhóm chat ({groupChats.length})
          </button>
        </div>

        <Button
          type="button"
          size="sm"
          loading={loading}
          disabled={
            sourceTab === "friends"
              ? selectedFriendIds.length === 0
              : !selectedGroupId
          }
          onClick={handleFind}
        >
          <Clock className="size-3.5" aria-hidden="true" />
          Tìm giờ rảnh chung
        </Button>
      </div>

      {/* Picker Body */}
      {sourceTab === "friends" ? (
        <div className="mt-3 space-y-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm bạn bè để so sánh lịch..."
              className="h-9 pl-8 text-xs"
            />
          </div>

          {friendsLoading && friends.length === 0 ? (
            <p className="py-3 text-center text-xs text-muted-foreground">
              Đang tải danh sách bạn bè...
            </p>
          ) : filteredFriends.length === 0 ? (
            <p className="py-3 text-center text-xs text-muted-foreground">
              {friends.length === 0
                ? "Bạn chưa có bạn bè nào để so sánh lịch."
                : "Không tìm thấy người bạn phù hợp."}
            </p>
          ) : (
            <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-border bg-muted/20 p-2 beautiful-scrollbar">
              {filteredFriends.map((friend) => {
                const selected = selectedFriendIds.includes(friend._id);
                return (
                  <button
                    key={friend._id}
                    type="button"
                    onClick={() => toggleFriend(friend._id)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1.5 rounded-full border py-1 pr-2.5 pl-1 text-xs font-medium transition-smooth",
                      selected
                        ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
                        : "border-border bg-card text-foreground hover:bg-muted",
                    )}
                  >
                    <UserAvatar
                      type="chat"
                      name={friend.fullName}
                      avatarUrl={friend.avatarUrl}
                      className="size-6 text-[10px]"
                    />
                    <span className="max-w-[140px] truncate">
                      {friend.fullName}
                    </span>
                    {selected ? (
                      <Check className="size-3.5 shrink-0" aria-hidden="true" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3">
          {groupChats.length === 0 ? (
            <p className="rounded-lg border border-border bg-muted/20 py-3 text-center text-xs text-muted-foreground">
              Bạn chưa tham gia nhóm chat nào.
            </p>
          ) : (
            <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-border bg-muted/20 p-2 beautiful-scrollbar">
              {groupChats.map((group) => {
                const selected = selectedGroupId === group._id;
                const name = group.group?.name || "Nhóm chat";
                return (
                  <button
                    key={group._id}
                    type="button"
                    onClick={() => setSelectedGroupId(group._id)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-smooth",
                      selected
                        ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
                        : "border-border bg-card text-foreground hover:bg-muted",
                    )}
                  >
                    <MessageSquare className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="max-w-[180px] truncate">{name}</span>
                    <span className="text-[10px] text-muted-foreground">
                      ({group.participants.length})
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Results & Transparent Notices */}
      {freeSlots ? (
        <div className="mt-3.5 space-y-2.5 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">
            Đã tính lịch của{" "}
            <span className="font-semibold text-foreground">
              {freeSlots.participants.length} người
            </span>
            :{" "}
            {freeSlots.participants.map((p) => p.fullName).join(", ")}
          </p>

          {freeSlots.skippedNoScheduleUsers.length > 0 ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              <AlertCircle
                className="mt-0.5 size-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>
                <strong>
                  {freeSlots.skippedNoScheduleUsers
                    .map((u) => u.fullName)
                    .join(", ")}
                </strong>{" "}
                chưa nhập lịch {freeSlots.semester} nên không tính vào giờ rảnh
                chung.
              </span>
            </div>
          ) : null}

          {freeSlots.skippedPrivateOrNonFriendCount > 0 ? (
            <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>
                Đã bỏ qua {freeSlots.skippedPrivateOrNonFriendCount} thành viên
                do cài đặt lịch riêng tư hoặc chưa kết bạn.
              </span>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-foreground">
              Khung giờ rảnh chung nổi bật
            </p>
            {topWindows.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Không có khung giờ nào tất cả mọi người đều rảnh.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {topWindows.map((w) => (
                  <span
                    key={`${w.day}-${w.startPeriod}-${w.endPeriod}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-200"
                  >
                    <span>{w.dayLabel}</span>
                    <span>·</span>
                    <span>
                      Tiết {w.startPeriod}
                      {w.endPeriod !== w.startPeriod ? `–${w.endPeriod}` : ""}
                    </span>
                    <span className="tabular-nums opacity-80">
                      ({w.startTime}–{w.endTime})
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
