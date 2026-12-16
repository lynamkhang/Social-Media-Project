import { useEffect, useMemo, useRef } from "react";
import { Pin, X } from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import MessageItem from "./MessageItem";

const dateLabelFmt = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const getDateDividerLabel = (iso: string) => {
  const date = new Date(iso);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const msgDayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((todayStart - msgDayStart) / 86400000);
  if (diffDays === 0) return "Hôm nay";
  if (diffDays === 1) return "Hôm qua";
  return dateLabelFmt.format(date);
};

const isDifferentDay = (a?: string, b?: string) => {
  if (!a || !b) return true;
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() !== db.getFullYear() ||
    da.getMonth() !== db.getMonth() ||
    da.getDate() !== db.getDate()
  );
};

const ChatWindowBody = () => {
  const userId = useAuthStore((s) => s.user?._id);
  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const bucket = useChatStore((s) =>
    s.activeConversationId ? s.messages[s.activeConversationId] : undefined,
  );
  const selectedConvo = useChatStore(
    (s) =>
      s.conversations.find((c) => c._id === s.activeConversationId) ??
      (s.draftConversation?._id === s.activeConversationId
        ? s.draftConversation
        : null),
  );
  const messageLoading = useChatStore((s) => s.messageLoading);
  const fetchMessages = useChatStore((s) => s.fetchMessages);
  const togglePinMessage = useChatStore((s) => s.togglePinMessage);
  const scrollRef = useRef<HTMLDivElement>(null);
  const topSentinelRef = useRef<HTMLDivElement>(null);

  const messages = useMemo(() => bucket?.items ?? [], [bucket?.items]);
  const hasMore = bucket?.hasMore ?? false;

  const lastMessageStatus = selectedConvo?.seenBy?.some(
    (s) => (typeof s === "string" ? s : s._id) !== userId,
  )
    ? "seen"
    : "delivered";

  const reversedMessages = useMemo(() => [...messages].reverse(), [messages]);

  useEffect(() => {
    const sentinel = topSentinelRef.current;
    const root = scrollRef.current;
    if (!sentinel || !root || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !useChatStore.getState().messageLoading) {
          fetchMessages(activeConversationId ?? undefined);
        }
      },
      { root, rootMargin: "100px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [activeConversationId, hasMore, fetchMessages]);

  if (!messages.length) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
        Chưa có tin nhắn nào. Hãy gửi lời chào để bắt đầu cuộc trò chuyện!
      </div>
    );
  }

  const pinned = selectedConvo?.pinnedMessage ?? null;

  const jumpToPinned = () => {
    if (!pinned?.messageId) return;
    document
      .getElementById(`msg-${pinned.messageId}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-chat-canvas">
      {pinned && selectedConvo ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-card/90 px-3 py-2 backdrop-blur-xs sm:px-5">
          <button
            type="button"
            onClick={jumpToPinned}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left outline-none"
          >
            <Pin
              className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold text-foreground">
                Tin nhắn đã ghim · {pinned.senderName || "Thành viên"}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {pinned.content ||
                  (pinned.messageType === "video"
                    ? "[Video]"
                    : pinned.messageType === "image"
                      ? "[Hình ảnh]"
                      : "Tin nhắn")}
              </p>
            </div>
          </button>
          <button
            type="button"
            aria-label="Bỏ ghim tin nhắn"
            onClick={() =>
              void togglePinMessage(selectedConvo._id, pinned.messageId, false)
            }
            className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <div
        ref={scrollRef}
        className="flex flex-1 flex-col-reverse gap-1 overflow-y-auto overflow-x-hidden px-3 py-3 sm:px-5 sm:py-4 beautiful-scrollbar"
      >
        {reversedMessages.map((message, revIndex) => {
          const origIndex = messages.length - 1 - revIndex;
          const prevMessage = messages[origIndex - 1];
          const showDateDivider = isDifferentDay(
            prevMessage?.createdAt,
            message.createdAt,
          );

          return (
            <div key={message.clientKey ?? message._id} className="space-y-1">
              {showDateDivider ? (
                <div className="my-3 flex items-center justify-center">
                  <span className="rounded-full border border-border/70 bg-card px-3 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {getDateDividerLabel(message.createdAt)}
                  </span>
                </div>
              ) : null}
              <MessageItem
                message={message}
                prevMessage={prevMessage}
                sender={selectedConvo?.participants.find(
                  (p) => p._id === message.senderId,
                )}
                showSenderName={selectedConvo?.type === "group"}
                isPinned={pinned?.messageId === message._id}
                isLastMessage={message._id === selectedConvo?.lastMessage?._id}
                lastMessageStatus={lastMessageStatus}
              />
            </div>
          );
        })}

        {messageLoading ? (
          <div className="py-2 text-center text-xs text-muted-foreground">
            Đang tải thêm tin nhắn...
          </div>
        ) : null}
        {hasMore ? <div ref={topSentinelRef} className="h-1 shrink-0" /> : null}
      </div>
    </div>
  );
};

export default ChatWindowBody;
