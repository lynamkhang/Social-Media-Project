import { useMemo } from "react";
import { useNavigate } from "react-router";
import { Bell, Check, MessageCircle, UserPlus, X } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import { Button } from "../ui/button";
import UserAvatar from "../profile/UserAvatar";

export function NotificationPopover() {
  const navigate = useNavigate();
  const userId = useAuthStore((s) => s.user?._id ?? "");
  const receivedRequests = useFriendStore((s) => s.receivedRequests);
  const acceptRequest = useFriendStore((s) => s.acceptRequest);
  const declineRequest = useFriendStore((s) => s.declineRequest);
  const conversations = useChatStore((s) => s.conversations);
  const selectConversation = useChatStore((s) => s.selectConversation);

  const unreadConversations = useMemo(
    () =>
      conversations.filter((c) => (c.unreadCounts?.[userId] ?? 0) > 0),
    [conversations, userId],
  );

  const totalCount = receivedRequests.length + unreadConversations.length;

  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={
            totalCount > 0
              ? `Thông báo, ${totalCount} mục chưa xử lý`
              : "Thông báo"
          }
          className="relative rounded-full text-muted-foreground hover:text-foreground"
        >
          <Bell className="size-[19px]" aria-hidden="true" />
          {totalCount > 0 ? (
            <span
              role="status"
              aria-atomic="true"
              className="absolute top-1 right-1 flex min-w-4 h-4 items-center justify-center rounded-full bg-engagement px-1 text-[10px] font-semibold text-white ring-2 ring-background"
            >
              {totalCount > 9 ? "9+" : totalCount}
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
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold text-foreground">Thông báo</h2>
            {totalCount > 0 ? (
              <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                {totalCount} mới
              </span>
            ) : null}
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-border beautiful-scrollbar">
            {totalCount === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                <Bell className="mb-2 size-8 text-muted-foreground/50" aria-hidden="true" />
                <p className="text-sm font-medium text-foreground">
                  Bạn đã cập nhật tất cả
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Lời mời kết bạn và tin nhắn mới sẽ xuất hiện tại đây.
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
                          <PopoverPrimitive.Close asChild key={convo._id}>
                            <button
                              type="button"
                              onClick={() => {
                                selectConversation(convo);
                                navigate("/chat");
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
                          </PopoverPrimitive.Close>
                        );
                      })}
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
