import { useEffect, useMemo } from "react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import type { Conversation } from "@/types/chat";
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

    // Thu thập ID những người bạn đã có cuộc trò chuyện direct thật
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
      <div className="p-4 text-center text-sm text-muted-foreground">
        Đang tải cuộc trò chuyện...
      </div>
    );
  }

  if (filteredConversations.length === 0) {
    return (
      <div className="p-4 text-center text-sm text-muted-foreground">
        {keyword
          ? "Không tìm thấy cuộc trò chuyện hoặc bạn bè phù hợp"
          : "Chưa có cuộc trò chuyện hoặc bạn bè nào"}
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
