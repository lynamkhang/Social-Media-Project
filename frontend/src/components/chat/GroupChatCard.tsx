import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { cn } from "@/lib/utils";
import type { Conversation } from "@/types/chat";
import ChatCard from "./ChatCard";
import UnreadCountBadge from "./UnreadCountBadge";
import GroupChatAvatar from "./GroupChatAvatar";

const GroupChatCard = ({ convo }: { convo: Conversation }) => {
  const { user } = useAuthStore();
  const {
    activeConversationId,
    setActiveConversation,
    setDraftConversation,
    messages,
    fetchMessages,
    markAsRead,
  } = useChatStore();

  if (!user) return null;

  const unreadCount = convo.unreadCounts?.[user._id] ?? 0;
  const name = convo.group?.name ?? "";
  const lastMsg = convo.lastMessage;
  const isSystem = lastMsg?.messageType === "system";
  const senderLabel =
    lastMsg?.senderId?._id === user._id
      ? "Bạn"
      : (lastMsg?.senderId?.fullName ?? "");

  const previewText = !lastMsg
    ? "Chưa có tin nhắn nào"
    : isSystem
      ? (lastMsg.content ?? "")
      : senderLabel
        ? `${senderLabel}: ${lastMsg.content ?? ""}`
        : (lastMsg.content ?? "");

  const handleSelectConversation = async (id: string) => {
    setActiveConversation(id);
    setDraftConversation(null);
    if (unreadCount > 0) {
      markAsRead(id);
    }
    if (!messages[id]) {
      await fetchMessages(id);
    }
  };

  return (
    <ChatCard
      convoId={convo._id}
      name={name}
      timestamp={lastMsg?.createdAt ? new Date(lastMsg.createdAt) : undefined}
      isActive={activeConversationId === convo._id}
      onSelect={handleSelectConversation}
      unreadCount={unreadCount}
      leftSection={
        <>
          {unreadCount > 0 && <UnreadCountBadge unreadCount={unreadCount} />}
          <GroupChatAvatar participants={convo.participants} type="chat" />
        </>
      }
      subtitle={
        <p
          className={cn(
            "text-sm truncate",
            isSystem
              ? "italic text-muted-foreground"
              : unreadCount > 0
                ? "font-medium text-foreground"
                : "text-muted-foreground",
          )}
        >
          {previewText}
        </p>
      }
    />
  );
};

export default GroupChatCard;
