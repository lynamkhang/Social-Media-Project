import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { MessageCircle, Search, UserPlus, Users, X } from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog";
import UserAvatar from "../profile/UserAvatar";

interface QuickSearchModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function QuickSearchModal({
  open,
  onOpenChange,
}: QuickSearchModalProps) {
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const currentUserId = useAuthStore((s) => s.user?._id);
  const friends = useFriendStore((s) => s.friends);
  const suggestions = useFriendStore((s) => s.suggestions);
  const fetchFriends = useFriendStore((s) => s.fetchFriends);
  const fetchSuggestions = useFriendStore((s) => s.fetchSuggestions);
  const conversations = useChatStore((s) => s.conversations);
  const selectConversation = useChatStore((s) => s.selectConversation);

  useEffect(() => {
    if (!open) return;
    if (friends.length === 0) fetchFriends();
    if (suggestions.length === 0) fetchSuggestions();
  }, [open, friends.length, suggestions.length, fetchFriends, fetchSuggestions]);

  const keyword = query.trim().toLowerCase();

  const matchedFriends = useMemo(() => {
    const list = !keyword
      ? friends.slice(0, 4)
      : friends.filter(
          (f) =>
            f.fullName.toLowerCase().includes(keyword) ||
            f.username?.toLowerCase().includes(keyword),
        );
    return list.slice(0, 5);
  }, [friends, keyword]);

  const matchedSuggestions = useMemo(() => {
    if (!keyword) return [];
    return suggestions
      .filter(
        (u) =>
          u.fullName.toLowerCase().includes(keyword) ||
          u.username?.toLowerCase().includes(keyword),
      )
      .slice(0, 4);
  }, [suggestions, keyword]);

  const matchedConversations = useMemo(() => {
    if (!keyword) return conversations.slice(0, 3);
    return conversations
      .filter((c) => {
        if (c.type === "group") {
          return (c.group?.name?.toLowerCase() ?? "").includes(keyword);
        }
        const other = c.participants.find((p) => p._id !== currentUserId);
        return (
          (other?.fullName?.toLowerCase() ?? "").includes(keyword) ||
          (other?.username?.toLowerCase() ?? "").includes(keyword)
        );
      })
      .slice(0, 4);
  }, [conversations, keyword, currentUserId]);

  const closeAndReset = () => {
    setQuery("");
    onOpenChange(false);
  };

  const hasResults =
    matchedFriends.length > 0 ||
    matchedSuggestions.length > 0 ||
    matchedConversations.length > 0;

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? onOpenChange(true) : closeAndReset())}>
      <DialogContent
        showCloseButton={false}
        className="top-[18%] max-w-lg translate-y-0 gap-0 overflow-hidden p-0"
      >
        <DialogTitle className="sr-only">Tìm kiếm trên UITSocial</DialogTitle>

        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm bạn bè, người dùng hoặc cuộc trò chuyện..."
            autoFocus
            className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Xóa từ khóa"
              className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
          <kbd className="hidden rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground sm:inline-block">
            ESC
          </kbd>
        </div>

        <div className="max-h-96 overflow-y-auto p-2 beautiful-scrollbar">
          {!hasResults ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Không tìm thấy kết quả phù hợp với &ldquo;{query}&rdquo;
            </p>
          ) : (
            <div className="space-y-3">
              {matchedFriends.length > 0 && (
                <div>
                  <p className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-muted-foreground">
                    <Users className="size-3.5" aria-hidden="true" />
                    Bạn bè
                  </p>
                  <div className="space-y-0.5">
                    {matchedFriends.map((f) => (
                      <button
                        key={f._id}
                        type="button"
                        onClick={() => {
                          navigate(`/profile/${f.username || f._id}`);
                          closeAndReset();
                        }}
                        className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-smooth hover:bg-muted"
                      >
                        <UserAvatar
                          type="chat"
                          name={f.fullName}
                          avatarUrl={f.avatarUrl}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">
                            {f.fullName}
                          </p>
                          {f.username && (
                            <p className="truncate text-xs text-muted-foreground">
                              @{f.username}
                            </p>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {matchedSuggestions.length > 0 && (
                <div>
                  <p className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-muted-foreground">
                    <UserPlus className="size-3.5" aria-hidden="true" />
                    Khám phá kết nối
                  </p>
                  <div className="space-y-0.5">
                    {matchedSuggestions.map((u) => (
                      <button
                        key={u._id}
                        type="button"
                        onClick={() => {
                          navigate(`/profile/${u.username || u._id}`);
                          closeAndReset();
                        }}
                        className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-smooth hover:bg-muted"
                      >
                        <UserAvatar
                          type="chat"
                          name={u.fullName}
                          avatarUrl={u.avatarUrl}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">
                            {u.fullName}
                          </p>
                          {u.username && (
                            <p className="truncate text-xs text-muted-foreground">
                              @{u.username}
                            </p>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {matchedConversations.length > 0 && (
                <div>
                  <p className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-muted-foreground">
                    <MessageCircle className="size-3.5" aria-hidden="true" />
                    Cuộc trò chuyện
                  </p>
                  <div className="space-y-0.5">
                    {matchedConversations.map((convo) => {
                      const other =
                        convo.type === "direct"
                          ? convo.participants.find((p) => p._id !== currentUserId)
                          : undefined;
                      const label =
                        convo.type === "group"
                          ? convo.group?.name || "Nhóm trò chuyện"
                          : other?.fullName || "Cuộc trò chuyện";

                      return (
                        <button
                          key={convo._id}
                          type="button"
                          onClick={() => {
                            selectConversation(convo);
                            navigate("/chat");
                            closeAndReset();
                          }}
                          className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-smooth hover:bg-muted"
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
                            {convo.lastMessage?.content && (
                              <p className="truncate text-xs text-muted-foreground">
                                {convo.lastMessage.content}
                              </p>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
