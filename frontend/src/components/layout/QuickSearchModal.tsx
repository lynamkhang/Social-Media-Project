import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
  FileText,
  Loader2,
  MessageCircle,
  Search,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import { userService, type SearchUserItem } from "@/services/userService";
import { postService } from "@/services/postService";
import type { Post } from "@/types/post";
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
  const [searching, setSearching] = useState(false);
  const [serverUsers, setServerUsers] = useState<SearchUserItem[]>([]);
  const [serverPosts, setServerPosts] = useState<Post[]>([]);

  const navigate = useNavigate();
  const currentUserId = useAuthStore((s) => s.user?._id);
  const friends = useFriendStore((s) => s.friends);
  const fetchFriends = useFriendStore((s) => s.fetchFriends);
  const conversations = useChatStore((s) => s.conversations);
  const selectConversation = useChatStore((s) => s.selectConversation);

  useEffect(() => {
    if (!open) return;
    if (friends.length === 0) void fetchFriends();
  }, [open, friends.length, fetchFriends]);

  const trimmed = query.trim();
  const keyword = trimmed.toLowerCase();

  useEffect(() => {
    if (!open || !trimmed) {
      setServerUsers([]);
      setServerPosts([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      void Promise.all([
        userService.searchUsers(trimmed, null, 6).catch(() => ({ users: [], nextCursor: null })),
        postService.getPosts(null, 5, { q: trimmed }).catch(() => ({ posts: [], nextCursor: null })),
      ]).then(([userRes, postRes]) => {
        if (cancelled) return;
        setServerUsers(userRes.users);
        setServerPosts(postRes.posts);
        setSearching(false);
      });
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, trimmed]);

  const localFriends = useMemo(() => {
    if (keyword) return [];
    return friends.slice(0, 4);
  }, [friends, keyword]);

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
    setServerUsers([]);
    setServerPosts([]);
    onOpenChange(false);
  };

  const hasResults = keyword
    ? serverUsers.length > 0 ||
      serverPosts.length > 0 ||
      matchedConversations.length > 0
    : localFriends.length > 0 || matchedConversations.length > 0;

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? onOpenChange(true) : closeAndReset())}>
      <DialogContent
        showCloseButton={false}
        className="top-[16%] max-w-lg translate-y-0 gap-0 overflow-hidden p-0"
      >
        <DialogTitle className="sr-only">Tìm kiếm trên UITSocial</DialogTitle>

        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          {searching ? (
            <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
          ) : (
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && trimmed) {
                navigate(`/?q=${encodeURIComponent(trimmed)}`);
                closeAndReset();
              }
            }}
            placeholder="Tìm mọi người, bài viết, #thẻ hoặc cuộc trò chuyện..."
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

        <div className="max-h-[26rem] overflow-y-auto p-2 beautiful-scrollbar">
          {searching && !hasResults ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Đang tìm kiếm trên UITSocial...
            </p>
          ) : !hasResults ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {keyword
                ? `Không tìm thấy kết quả phù hợp với "${trimmed}"`
                : "Nhập tên, @username hoặc nội dung bài viết để tìm kiếm."}
            </p>
          ) : (
            <div className="space-y-3">
              {/* Empty query: Quick friends list */}
              {localFriends.length > 0 && (
                <div>
                  <p className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-muted-foreground">
                    <Users className="size-3.5" aria-hidden="true" />
                    Bạn bè
                  </p>
                  <div className="space-y-0.5">
                    {localFriends.map((f) => (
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

              {/* Server-searched users */}
              {serverUsers.length > 0 && (
                <div>
                  <p className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-muted-foreground">
                    <UserPlus className="size-3.5" aria-hidden="true" />
                    Mọi người
                  </p>
                  <div className="space-y-0.5">
                    {serverUsers.map((u) => (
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
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-sm font-medium text-foreground">
                              {u.fullName}
                            </p>
                            {u.isFriend ? (
                              <span className="shrink-0 rounded-full bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground">
                                Bạn bè
                              </span>
                            ) : null}
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            @{u.username}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Server-searched posts */}
              {serverPosts.length > 0 && (
                <div>
                  <div className="flex items-center justify-between px-2.5 py-1">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                      <FileText className="size-3.5" aria-hidden="true" />
                      Bài viết
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        navigate(`/?q=${encodeURIComponent(trimmed)}`);
                        closeAndReset();
                      }}
                      className="cursor-pointer text-xs font-medium text-primary hover:underline"
                    >
                      Xem trên bảng tin
                    </button>
                  </div>
                  <div className="space-y-0.5">
                    {serverPosts.map((p) => {
                      const authorName =
                        typeof p.userId === "string"
                          ? "Thành viên"
                          : p.userId.fullName;
                      const authorAvatar =
                        typeof p.userId === "string"
                          ? undefined
                          : p.userId.avatarUrl;
                      return (
                        <button
                          key={p._id}
                          type="button"
                          onClick={() => {
                            navigate(`/posts/${p._id}`);
                            closeAndReset();
                          }}
                          className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-smooth hover:bg-muted"
                        >
                          <UserAvatar
                            type="chat"
                            name={authorName}
                            avatarUrl={authorAvatar}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-foreground">
                              {p.caption || "(Bài viết đính kèm media)"}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {authorName}
                              {p.tags?.length ? ` · #${p.tags.slice(0, 2).join(" #")}` : ""}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Conversations */}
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
