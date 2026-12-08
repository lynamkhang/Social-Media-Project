import { memo } from "react";
import type { Conversation } from "@/types/chat";
import ChatCard from "./ChatCard";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { cn } from "@/lib/utils";
import UserAvatar from "../profile/UserAvatar";
import StatusBadge from "./StatusBadge";
import UnreadCountBadge from "./UnreadCountBadge";
import { useSocketStore } from "@/stores/useSocketStore";

const DirectMessageCard = ({ convo }: { convo: Conversation }) => {
  const user = useAuthStore((s) => s.user);
  const isActive = useChatStore((s) => s.activeConversationId === convo._id);
  const selectConversation = useChatStore((s) => s.selectConversation);
  const otherUser = user
    ? convo.participants.find((p) => p._id !== user._id)
    : undefined;
  const isOnline = useSocketStore((s) =>
    otherUser ? s.onlineUsers.includes(otherUser._id) : false,
  );

  if (!user || !otherUser) return null;

  const unreadCount = convo.unreadCounts?.[user._id] ?? 0;
  const lastMessage = convo.isplaceholder
    ? "Các bạn đã là bạn bè. Bắt đầu cuộc trò chuyện!"
    : (convo.lastMessage?.content ?? "");

  return (
    <ChatCard
      convoId={convo._id}
      name={otherUser.fullName ?? ""}
      timestamp={
        convo.lastMessage?.createdAt
          ? new Date(convo.lastMessage.createdAt)
          : undefined
      }
      isActive={isActive}
      onSelect={() => selectConversation(convo)}
      unreadCount={unreadCount}
      leftSection={
        <>
          <UserAvatar
            type="sidebar"
            name={otherUser.fullName ?? ""}
            avatarUrl={otherUser.avatarUrl ?? undefined}
          />
          <StatusBadge status={isOnline ? "online" : "offline"} />
          {unreadCount > 0 && <UnreadCountBadge unreadCount={unreadCount} />}
        </>
      }
      subtitle={
        <p
          className={cn(
            "text-sm truncate",
            unreadCount > 0
              ? "font-medium text-foreground"
              : "text-muted-foreground",
          )}
        >
          {lastMessage}
        </p>
      }
    />
  );
};

export default memo(DirectMessageCard);
