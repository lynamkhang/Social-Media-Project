import { useEffect, useMemo } from "react";
import { MessageCircle } from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import type { Conversation } from "@/types/chat";
import { Skeleton } from "../ui/skeleton";
import DirectMessageCard from "./DirectMessageCard";
import GroupChatCard from "./GroupChatCard";

interface AllChatListProps {
  search?: string;
  filter?: "all" | "unread" | "group";
}

const AllChatList = ({ search = "", filter = "all" }: AllChatListProps) => {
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
      {filteredConversations.map((convo) =>
        convo.type === "group" ? (
          <GroupChatCard key={convo._id} convo={convo} />
        ) : (
          <DirectMessageCard key={convo._id} convo={convo} />
        ),
      )}
    </div>
  );
};

export default AllChatList;
