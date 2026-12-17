import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
  Bell,
  CalendarDays,
  Check,
  CheckCheck,
  Heart,
  MessageCircle,
  MessageSquare,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import { useNotificationStore } from "@/stores/useNotificationStore";
import type { AppNotification } from "@/services/notificationService";
import { cn, formatOnlineTime } from "@/lib/utils";
import { Button } from "../ui/button";
import UserAvatar from "../profile/UserAvatar";

const describeNotification = (n: AppNotification): string => {
  switch (n.type) {
    case "post_like":
      return "đã thích bài viết của bạn";
    case "post_comment":
      return n.preview
        ? `đã bình luận: "${n.preview}"`
        : "đã bình luận vào bài viết của bạn";
    case "friend_accepted":
      return "đã chấp nhận lời mời kết bạn của bạn";
    case "group_invite":
      return n.status === "accepted"
        ? `đã mời bạn vào nhóm "${n.preview}" · Đã tham gia`
        : `đã mời bạn vào nhóm "${n.preview}" · Đã từ chối`;
    case "group_invite_accepted":
      return n.preview
        ? `đã tham gia nhóm "${n.preview}"`
        : "đã chấp nhận lời mời vào nhóm";
    case "group_removed":
      return n.preview
        ? `đã xóa bạn khỏi nhóm "${n.preview}"`
        : "đã xóa bạn khỏi nhóm trò chuyện";
    case "schedule_approval_request": {
      const base = n.preview
        ? `đề xuất thay đổi lịch học: ${n.preview}`
        : "đề xuất thay đổi lịch học";
      if (n.status === "accepted") return `${base} · Đã duyệt`;
      if (n.status === "declined") return `${base} · Đã từ chối`;
      return base;
    }
    case "schedule_change": {
      const base = n.preview
        ? `thông báo lịch học: ${n.preview}`
        : "đã thông báo thay đổi lịch học";
      if (n.status === "accepted") return `${base} · Đã áp dụng`;
      if (n.status === "declined") return `${base} · Đã bỏ qua`;
      return base;
    }
    case "schedule_notice_reviewed":
      return n.preview
        ? `đã phản hồi đề xuất lịch học: ${n.preview}`
        : "đã phản hồi đề xuất lịch học của bạn";
    default:
      return n.preview || "có thông báo mới";
  }
};

const NotificationTypeBadge = ({ type }: { type: AppNotification["type"] }) => {
  const base =
    "absolute -right-0.5 -bottom-0.5 flex size-4 items-center justify-center rounded-full ring-2 ring-popover text-white";
  switch (type) {
    case "post_like":
      return (
        <span className={cn(base, "bg-engagement")}>
          <Heart className="size-2.5 fill-current" aria-hidden="true" />
        </span>
      );
    case "post_comment":
      return (
        <span className={cn(base, "bg-primary")}>
          <MessageSquare className="size-2.5" aria-hidden="true" />
        </span>
      );
    case "friend_accepted":
      return (
        <span className={cn(base, "bg-success")}>
          <UserCheck className="size-2.5" aria-hidden="true" />
        </span>
      );
    case "group_removed":
      return (
        <span className={cn(base, "bg-destructive")}>
          <UserMinus className="size-2.5" aria-hidden="true" />
        </span>
      );
    case "schedule_approval_request":
    case "schedule_change":
    case "schedule_notice_reviewed":
      return (
        <span className={cn(base, "bg-primary")}>
          <CalendarDays className="size-2.5" aria-hidden="true" />
        </span>
      );
    default:
      return (
        <span className={cn(base, "bg-primary")}>
          <Users className="size-2.5" aria-hidden="true" />
        </span>
      );
  }
};

export function NotificationPopover() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const userId = useAuthStore((s) => s.user?._id ?? "");
  const receivedRequests = useFriendStore((s) => s.receivedRequests);
  const acceptRequest = useFriendStore((s) => s.acceptRequest);
  const declineRequest = useFriendStore((s) => s.declineRequest);
  const conversations = useChatStore((s) => s.conversations);
  const openChatDock = useChatStore((s) => s.openChatDock);

  const notifications = useNotificationStore((s) => s.notifications);
  const unreadNotifCount = useNotificationStore((s) => s.unreadCount);
  const actingId = useNotificationStore((s) => s.actingId);
  const markRead = useNotificationStore((s) => s.markRead);
  const markAllRead = useNotificationStore((s) => s.markAllRead);
  const acceptGroupInvite = useNotificationStore((s) => s.acceptGroupInvite);
  const declineGroupInvite = useNotificationStore((s) => s.declineGroupInvite);
  const approveScheduleNotice = useNotificationStore(
    (s) => s.approveScheduleNotice,
  );
  const rejectScheduleNotice = useNotificationStore(
    (s) => s.rejectScheduleNotice,
  );
  const applyScheduleNotice = useNotificationStore((s) => s.applyScheduleNotice);
  const dismissScheduleNotice = useNotificationStore(
    (s) => s.dismissScheduleNotice,
  );

  const unreadConversations = useMemo(
    () =>
      conversations.filter((c) => (c.unreadCounts?.[userId] ?? 0) > 0),
    [conversations, userId],
  );

  const { pendingGroupInvites, pendingScheduleNotices, activityNotifications } =
    useMemo(() => {
      const pending: AppNotification[] = [];
      const schedulePending: AppNotification[] = [];
      const activity: AppNotification[] = [];
      for (const n of notifications) {
        if (n.type === "group_invite" && n.status === "pending") {
          pending.push(n);
        } else if (
          (n.type === "schedule_approval_request" ||
            n.type === "schedule_change") &&
          n.status === "pending" &&
          n.scheduleNoticeId
        ) {
          schedulePending.push(n);
        } else {
          activity.push(n);
        }
      }
      return {
        pendingGroupInvites: pending,
        pendingScheduleNotices: schedulePending,
        activityNotifications: activity,
      };
    }, [notifications]);

  const badgeCount =
    receivedRequests.length + unreadConversations.length + unreadNotifCount;
  const hasAnyItem =
    receivedRequests.length > 0 ||
    pendingGroupInvites.length > 0 ||
    pendingScheduleNotices.length > 0 ||
    unreadConversations.length > 0 ||
    activityNotifications.length > 0;

  const handleOpenNotification = (n: AppNotification) => {
    void markRead(n._id);
    setOpen(false);

    if (n.postId) {
      const params = new URLSearchParams();
      if (n.commentId) params.set("commentId", n.commentId);
      else if (n.type === "post_comment") params.set("comments", "1");
      const suffix = params.toString();
      navigate(`/posts/${n.postId}${suffix ? `?${suffix}` : ""}`);
      return;
    }

    if (n.type === "friend_accepted") {
      navigate(`/profile/${n.actor.username || n.actor._id}`);
      return;
    }

    if (
      n.type === "schedule_approval_request" ||
      n.type === "schedule_change" ||
      n.type === "schedule_notice_reviewed"
    ) {
      navigate("/schedule");
      return;
    }

    if (
      n.conversationId &&
      (n.type === "group_invite_accepted" ||
        (n.type === "group_invite" && n.status === "accepted"))
    ) {
      const convo = conversations.find((c) => c._id === n.conversationId);
      if (!convo || !openChatDock(convo)) {
        navigate("/chat");
      }
    }
  };

  const handleAcceptGroup = async (notificationId: string) => {
    const convo = await acceptGroupInvite(notificationId);
    if (convo) {
      setOpen(false);
      navigate("/chat");
    }
  };

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={
            badgeCount > 0
              ? `Thông báo, ${badgeCount} mục chưa xử lý`
              : "Thông báo"
          }
          className="relative rounded-full text-muted-foreground hover:text-foreground"
        >
          <Bell className="size-[19px]" aria-hidden="true" />
          {badgeCount > 0 ? (
            <span
              role="status"
              aria-atomic="true"
              className="absolute top-1 right-1 flex min-w-4 h-4 items-center justify-center rounded-full bg-engagement px-1 text-[10px] font-semibold text-white ring-2 ring-background"
            >
              {badgeCount > 9 ? "9+" : badgeCount}
            </span>
          ) : null}
        </Button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="end"
          sideOffset={8}
          className="z-50 w-80 sm:w-96 overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-[var(--shadow-popover)] outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-foreground">Thông báo</h2>
              {badgeCount > 0 ? (
                <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                  {badgeCount} mới
                </span>
              ) : null}
            </div>
            {unreadNotifCount > 0 ? (
              <button
                type="button"
                onClick={() => void markAllRead()}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                <CheckCheck className="size-3.5" aria-hidden="true" />
                <span>Đọc tất cả</span>
              </button>
            ) : null}
          </div>

          <div className="max-h-[26rem] overflow-y-auto divide-y divide-border beautiful-scrollbar">
            {!hasAnyItem ? (
              <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                <Bell
                  className="mb-2 size-8 text-muted-foreground/50"
                  aria-hidden="true"
                />
                <p className="text-sm font-medium text-foreground">
                  Bạn đã cập nhật tất cả
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Lời mời kết bạn, mời vào nhóm, tin nhắn và tương tác bài viết sẽ
                  xuất hiện tại đây.
                </p>
              </div>
            ) : (
              <>
                {receivedRequests.length > 0 ? (
                  <div className="p-2">
                    <p className="flex items-center gap-1.5 px-2 py-1 text-xs font-semibold text-muted-foreground">
                      <UserPlus className="size-3.5" aria-hidden="true" />
                      Lời mời kết bạn ({receivedRequests.length})
                    </p>
                    <div className="space-y-1">
                      {receivedRequests.slice(0, 5).map((req) => (
                        <div
                          key={req._id}
                          className="flex items-center gap-2.5 rounded-xl p-2 hover:bg-muted/60 transition-smooth"
                        >
                          <UserAvatar
                            type="chat"
                            name={req.from?.fullName ?? ""}
                            avatarUrl={req.from?.avatarUrl}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-foreground">
                              {req.from?.fullName}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              Đã gửi lời mời kết bạn
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <Button
                              type="button"
                              size="icon-xs"
                              onClick={() => acceptRequest(req._id)}
                              aria-label={`Chấp nhận ${req.from?.fullName}`}
                            >
                              <Check className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="outline"
                              onClick={() => declineRequest(req._id)}
                              aria-label={`Từ chối ${req.from?.fullName}`}
                            >
                              <X className="size-3.5" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {pendingGroupInvites.length > 0 ? (
                  <div className="p-2">
                    <p className="flex items-center gap-1.5 px-2 py-1 text-xs font-semibold text-muted-foreground">
                      <Users className="size-3.5" aria-hidden="true" />
                      Lời mời vào nhóm ({pendingGroupInvites.length})
                    </p>
                    <div className="space-y-1">
                      {pendingGroupInvites.map((invite) => {
                        const busy = actingId === invite._id;
                        return (
                          <div
                            key={invite._id}
                            className="flex items-center gap-2.5 rounded-xl bg-secondary/40 p-2 hover:bg-secondary/70 transition-smooth"
                          >
                            <div className="relative shrink-0">
                              <UserAvatar
                                type="chat"
                                name={invite.actor.fullName}
                                avatarUrl={invite.actor.avatarUrl ?? undefined}
                              />
                              <NotificationTypeBadge type="group_invite" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs leading-snug text-foreground">
                                <span className="font-semibold">
                                  {invite.actor.fullName}
                                </span>{" "}
                                mời bạn vào nhóm{" "}
                                <span className="font-semibold">
                                  "{invite.preview || "Nhóm trò chuyện"}"
                                </span>
                              </p>
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                {formatOnlineTime(new Date(invite.createdAt))}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                type="button"
                                size="icon-xs"
                                disabled={busy}
                                onClick={() => void handleAcceptGroup(invite._id)}
                                aria-label={`Chấp nhận vào nhóm ${invite.preview}`}
                              >
                                <Check className="size-3.5" />
                              </Button>
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="outline"
                                disabled={busy}
                                onClick={() => void declineGroupInvite(invite._id)}
                                aria-label={`Từ chối vào nhóm ${invite.preview}`}
                              >
                                <X className="size-3.5" />
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {pendingScheduleNotices.length > 0 ? (
                  <div className="p-2">
                    <p className="flex items-center gap-1.5 px-2 py-1 text-xs font-semibold text-muted-foreground">
                      <CalendarDays className="size-3.5" aria-hidden="true" />
                      Thay đổi lịch học ({pendingScheduleNotices.length})
                    </p>
                    <div className="space-y-1">
                      {pendingScheduleNotices.map((n) => {
                        const busy = actingId === n._id;
                        const noticeId = n.scheduleNoticeId!;
                        const isApproval = n.type === "schedule_approval_request";
                        return (
                          <div
                            key={n._id}
                            className="rounded-xl bg-secondary/40 p-2.5 transition-smooth hover:bg-secondary/70"
                          >
                            <div className="flex items-start gap-2.5">
                              <div className="relative mt-0.5 shrink-0">
                                <UserAvatar
                                  type="chat"
                                  name={n.actor.fullName}
                                  avatarUrl={n.actor.avatarUrl ?? undefined}
                                />
                                <NotificationTypeBadge type={n.type} />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-xs leading-snug text-foreground">
                                  <span className="font-semibold">
                                    {n.actor.fullName}
                                  </span>{" "}
                                  {describeNotification(n)}
                                </p>
                                <p className="mt-0.5 text-[11px] text-muted-foreground">
                                  {formatOnlineTime(new Date(n.createdAt))}
                                </p>
                              </div>
                            </div>
                            <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
                              <Button
                                type="button"
                                size="xs"
                                disabled={busy}
                                onClick={() =>
                                  void (isApproval
                                    ? approveScheduleNotice(n._id, noticeId)
                                    : applyScheduleNotice(n._id, noticeId))
                                }
                              >
                                {isApproval
                                  ? "Duyệt & gửi lớp"
                                  : "Áp dụng vào lịch"}
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                disabled={busy}
                                onClick={() =>
                                  void (isApproval
                                    ? rejectScheduleNotice(n._id, noticeId)
                                    : dismissScheduleNotice(n._id, noticeId))
                                }
                              >
                                {isApproval ? "Từ chối" : "Bỏ qua"}
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {unreadConversations.length > 0 ? (
                  <div className="p-2">
                    <p className="flex items-center gap-1.5 px-2 py-1 text-xs font-semibold text-muted-foreground">
                      <MessageCircle className="size-3.5" aria-hidden="true" />
                      Tin nhắn chưa đọc ({unreadConversations.length})
                    </p>
                    <div className="space-y-1">
                      {unreadConversations.slice(0, 5).map((convo) => {
                        const other =
                          convo.type === "direct"
                            ? convo.participants.find((p) => p._id !== userId)
                            : undefined;
                        const label =
                          convo.type === "group"
                            ? convo.group?.name || "Nhóm trò chuyện"
                            : other?.fullName || "Cuộc trò chuyện";
                        const count = convo.unreadCounts?.[userId] ?? 0;

                        return (
                          <button
                            key={convo._id}
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              if (!openChatDock(convo)) {
                                navigate("/chat");
                              }
                            }}
                            className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl p-2 text-left hover:bg-muted transition-smooth"
                          >
                            <UserAvatar
                              type="chat"
                              name={label}
                              avatarUrl={other?.avatarUrl ?? undefined}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-foreground">
                                {label}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {convo.lastMessage?.content || "Tin nhắn mới"}
                              </p>
                            </div>
                            <span className="flex min-w-5 h-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">
                              {count > 9 ? "9+" : count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {activityNotifications.length > 0 ? (
                  <div className="p-2">
                    <p className="flex items-center gap-1.5 px-2 py-1 text-xs font-semibold text-muted-foreground">
                      <Bell className="size-3.5" aria-hidden="true" />
                      Hoạt động gần đây
                    </p>
                    <div className="space-y-1">
                      {activityNotifications.map((n) => (
                        <button
                          key={n._id}
                          type="button"
                          onClick={() => handleOpenNotification(n)}
                          className={cn(
                            "flex w-full cursor-pointer items-start gap-2.5 rounded-xl p-2 text-left transition-smooth hover:bg-muted",
                            !n.read && "bg-secondary/45",
                          )}
                        >
                          <div className="relative mt-0.5 shrink-0">
                            <UserAvatar
                              type="chat"
                              name={n.actor.fullName}
                              avatarUrl={n.actor.avatarUrl ?? undefined}
                            />
                            <NotificationTypeBadge type={n.type} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="line-clamp-2 text-xs leading-snug text-foreground">
                              <span className="font-semibold">
                                {n.actor.fullName}
                              </span>{" "}
                              {describeNotification(n)}
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {formatOnlineTime(new Date(n.createdAt))}
                            </p>
                          </div>
                          {!n.read ? (
                            <span
                              aria-label="Chưa đọc"
                              className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                            />
                          ) : null}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
