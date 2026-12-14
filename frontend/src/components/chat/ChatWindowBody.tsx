import { useEffect, useMemo, useRef } from "react";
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

  return (
    <div className="flex h-full flex-col overflow-hidden bg-chat-canvas px-3 py-3 sm:px-5 sm:py-4">
      <div
        ref={scrollRef}
        className="flex flex-1 flex-col-reverse gap-1 overflow-y-auto overflow-x-hidden beautiful-scrollbar"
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
