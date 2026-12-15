import { memo, useEffect, useMemo } from "react";
import { MessageCircle } from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import { useSocketStore } from "@/stores/useSocketStore";
import type { Conversation } from "@/types/chat";
import { cn, formatOnlineTime } from "@/lib/utils";
import { Skeleton } from "../ui/skeleton";
import UserAvatar from "../profile/UserAvatar";
import GroupChatAvatar from "./GroupChatAvatar";
import StatusBadge from "./StatusBadge";
import UnreadCountBadge from "./UnreadCountBadge";

interface ConversationRowProps {
  convo: Conversation;
  onSelectConversation?: () => void;
}

const ConversationRow = memo(
  ({ convo, onSelectConversation }: ConversationRowProps) => {
    const user = useAuthStore((s) => s.user);
    const isActive = useChatStore((s) => s.activeConversationId === convo._id);
    const selectConversation = useChatStore((s) => s.selectConversation);
    const isGroup = convo.type === "group";
    const otherUser =
      !isGroup && user
        ? convo.participants.find((p) => p._id !== user._id)
        : undefined;
    const isOnline = useSocketStore((s) =>
      otherUser ? s.onlineUsers.includes(otherUser._id) : false,
    );

    if (!user || (!isGroup && !otherUser)) return null;

    const unreadCount = convo.unreadCounts?.[user._id] ?? 0;
    const lastMsg = convo.lastMessage;
    const isSystem = isGroup && lastMsg?.messageType === "system";
    const name = isGroup ? (convo.group?.name ?? "") : (otherUser?.fullName ?? "");
    const timestamp = lastMsg?.createdAt ? new Date(lastMsg.createdAt) : undefined;

    let previewText: string;
    if (isGroup) {
      const senderLabel =
        lastMsg?.senderId?._id === user._id
          ? "Bạn"
          : (lastMsg?.senderId?.fullName ?? "");
      previewText = !lastMsg
        ? "Chưa có tin nhắn nào"
        : isSystem
          ? (lastMsg.content ?? "")
          : senderLabel
            ? `${senderLabel}: ${lastMsg.content ?? ""}`
            : (lastMsg.content ?? "");
    } else {
      previewText = convo.isplaceholder
        ? "Các bạn đã là bạn bè. Bắt đầu trò chuyện!"
        : (lastMsg?.content ?? "");
    }

    return (
      <button
        type="button"
        onClick={() => {
          selectConversation(convo);
          onSelectConversation?.();
        }}
        aria-current={isActive ? "true" : undefined}
        className={cn(
          "group flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-smooth outline-none focus-visible:ring-2 focus-visible:ring-ring",
          isActive
            ? "bg-secondary text-foreground ring-1 ring-primary/20"
            : "hover:bg-muted/70",
        )}
      >
        <div className="relative shrink-0">
          {isGroup ? (
            <>
              {unreadCount > 0 ? <UnreadCountBadge unreadCount={unreadCount} /> : null}
              <GroupChatAvatar participants={convo.participants} type="chat" />
            </>
          ) : (
            <>
              <UserAvatar
                type="sidebar"
                name={name}
                avatarUrl={otherUser?.avatarUrl ?? undefined}
              />
              <StatusBadge status={isOnline ? "online" : "offline"} />
              {unreadCount > 0 ? <UnreadCountBadge unreadCount={unreadCount} /> : null}
            </>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="mb-0.5 flex items-center justify-between gap-2">
            <h3
              className={cn(
                "truncate text-sm",
                unreadCount > 0 || isActive
                  ? "font-semibold text-foreground"
                  : "font-medium text-foreground",
              )}
            >
              {name}
            </h3>

            {timestamp ? (
              <span
                className={cn(
                  "shrink-0 text-[11px]",
                  unreadCount > 0
                    ? "font-semibold text-primary"
                    : "text-muted-foreground",
                )}
              >
                {formatOnlineTime(timestamp)}
              </span>
            ) : null}
          </div>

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
        </div>
      </button>
    );
  },
);

interface AllChatListProps {
  search?: string;
  filter?: "all" | "unread" | "group";
  onSelectConversation?: () => void;
}

const AllChatList = ({
  search = "",
  filter = "all",
  onSelectConversation,
}: AllChatListProps) => {
  const { conversations, convoLoading, fetchConversations } = useChatStore();
  const { friends, loading: friendsLoading, fetchFriends } = useFriendStore();
  const { user } = useAuthStore();

  useEffect(() => {
    fetchConversations();
    fetchFriends();
  }, [fetchConversations, fetchFriends]);

  const conversationsWithPlaceholders = useMemo<Conversation[]>(() => {
    if (!user) return conversations;

    const existingDirectUserIds = new Set(
      conversations
        .filter((convo) => convo.type === "direct")
        .flatMap((convo) => convo.participants.map((p) => p._id))
        .filter((id) => id !== user._id),
    );

    const placeholders: Conversation[] = friends
      .filter((friend) => !existingDirectUserIds.has(friend._id))
      .map((friend) => ({
        _id: `draft-${friend._id}`,
        type: "direct",
        participants: [
          {
            _id: user._id,
            username: user.username,
            fullName: user.fullName,
            avatarUrl: user.avatarUrl ?? null,
            joinedAt: "",
          },
          {
            _id: friend._id,
            username: friend.username,
            fullName: friend.fullName,
            avatarUrl: friend.avatarUrl ?? null,
            joinedAt: "",
          },
        ],
        seenBy: [],
        lastMessage: null,
        unreadCounts: {},
        createdAt: "",
        updatedAt: "",
        isplaceholder: true,
      }));

    return [...conversations, ...placeholders];
  }, [conversations, friends, user]);

  const keyword = search.trim().toLowerCase();

  const filteredConversations = useMemo(() => {
    return conversationsWithPlaceholders.filter((convo) => {
      if (filter === "group" && convo.type !== "group") return false;
      if (filter === "unread" && !(convo.unreadCounts?.[user?._id ?? ""] > 0)) {
        return false;
      }
      if (!keyword) return true;

      if (convo.type === "group") {
        return (convo.group?.name?.toLowerCase() ?? "").includes(keyword);
      }

      const otherUser = convo.participants.find((p) => p._id !== user?._id);
      return (
        (otherUser?.fullName?.toLowerCase() ?? "").includes(keyword) ||
        (otherUser?.username?.toLowerCase() ?? "").includes(keyword)
      );
    });
  }, [conversationsWithPlaceholders, filter, keyword, user?._id]);

  if (
    (convoLoading || friendsLoading) &&
    conversationsWithPlaceholders.length === 0
  ) {
    return (
      <div aria-busy="true" className="space-y-2 p-2.5">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div key={idx} className="flex items-center gap-3 p-2">
            <Skeleton className="size-11 rounded-full shrink-0" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-2/3" />
              <Skeleton className="h-3 w-4/5" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (filteredConversations.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
        <MessageCircle
          className="mb-2 size-8 text-muted-foreground/50"
          aria-hidden="true"
        />
        <p className="text-sm font-medium text-foreground">
          {keyword ? "Không tìm thấy kết quả" : "Chưa có cuộc trò chuyện"}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {keyword
            ? "Thử từ khóa khác hoặc xóa bộ lọc."
            : "Kết bạn mới để bắt đầu nhắn tin."}
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-2 space-y-1">
      {filteredConversations.map((convo) => (
        <ConversationRow
          key={convo._id}
          convo={convo}
          onSelectConversation={onSelectConversation}
        />
      ))}
    </div>
  );
};

export default AllChatList;
