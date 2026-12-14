import { memo } from "react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useSidebar } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import type { Conversation } from "@/types/chat";
import ChatCard from "./ChatCard";
import UnreadCountBadge from "./UnreadCountBadge";
import GroupChatAvatar from "./GroupChatAvatar";

const GroupChatCard = ({ convo }: { convo: Conversation }) => {
  const user = useAuthStore((s) => s.user);
  const isActive = useChatStore((s) => s.activeConversationId === convo._id);
  const selectConversation = useChatStore((s) => s.selectConversation);
  const { isMobile, setOpenMobile } = useSidebar();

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

  return (
    <ChatCard
      convoId={convo._id}
      name={name}
      timestamp={lastMsg?.createdAt ? new Date(lastMsg.createdAt) : undefined}
      isActive={isActive}
      onSelect={() => {
        selectConversation(convo);
        if (isMobile) setOpenMobile(false);
      }}
      unreadCount={unreadCount}
      leftSection={
        <>
          {unreadCount > 0 ? <UnreadCountBadge unreadCount={unreadCount} /> : null}
          <GroupChatAvatar participants={convo.participants} type="chat" />
        </>
      }
      subtitle={
        <p
          className={cn(
            "truncate text-xs",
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

export default memo(GroupChatCard);
