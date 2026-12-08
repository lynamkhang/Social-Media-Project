import { useEffect, useMemo, useRef } from "react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import MessageItem from "./MessageItem";

const ChatWindowBody = () => {
  const { user } = useAuthStore();
  const {
    activeConversationId,
    conversations,
    draftConversation,
    messages: allMessages,
    messageLoading,
    fetchMessages,
  } = useChatStore();
  const scrollRef = useRef<HTMLDivElement>(null);
  const topSentinelRef = useRef<HTMLDivElement>(null);

  const bucket = activeConversationId
    ? allMessages[activeConversationId]
    : undefined;
  const messages = useMemo(() => bucket?.items ?? [], [bucket?.items]);
  const hasMore = bucket?.hasMore ?? false;

  const selectedConvo =
    conversations.find((c) => c._id === activeConversationId) ??
    (draftConversation?._id === activeConversationId
      ? draftConversation
      : null);

  const lastMessageStatus = selectedConvo?.seenBy?.some(
    (s) => (typeof s === "string" ? s : s._id) !== user?._id,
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
      <div className="flex h-full items-center justify-center text-muted-foreground">
        Chưa có tin nhắn nào trong cuộc trò chuyện này.
      </div>
    );
  }

  return (
    <div className="p-4 bg-primary-foreground h-full flex flex-col overflow-hidden">
      {/* flex-col-reverse starts natively at the bottom (newest message) without scrollTo/scrollIntoView */}
      <div
        ref={scrollRef}
        className="flex flex-col-reverse gap-1 flex-1 overflow-y-auto overflow-x-hidden beautiful-scrollbar"
      >
        {reversedMessages.map((message, revIndex) => {
          const origIndex = messages.length - 1 - revIndex;
          return (
            <MessageItem
              key={message.clientKey ?? message._id}
              message={message}
              prevMessage={messages[origIndex - 1]}
              sender={selectedConvo?.participants.find(
                (p) => p._id === message.senderId,
              )}
              showSenderName={selectedConvo?.type === "group"}
              isLastMessage={message._id === selectedConvo?.lastMessage?._id}
              lastMessageStatus={lastMessageStatus}
            />
          );
        })}

        {messageLoading && (
          <div className="py-2 text-center text-xs text-muted-foreground">
            Đang tải thêm tin nhắn...
          </div>
        )}
        {hasMore && <div ref={topSentinelRef} className="h-1 shrink-0" />}
      </div>
    </div>
  );
};

export default ChatWindowBody;
