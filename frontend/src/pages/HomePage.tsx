import { useEffect, useMemo, useRef } from "react";
import { Link, useNavigate } from "react-router";
import {
  AlertCircle,
  Newspaper,
  RefreshCw,
  UserPlus,
  Users,
} from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import { usePostStore } from "@/stores/usePostStore";
import { useSocketStore } from "@/stores/useSocketStore";
import type { Conversation } from "@/types/chat";
import type { FriendUser } from "@/types/friend";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { CreatePostBox } from "@/components/post/CreatePostBox";
import { PostCard } from "@/components/post/PostCard";
import UserAvatar from "@/components/profile/UserAvatar";
import StatusBadge from "@/components/chat/StatusBadge";

const PostCardSkeleton = () => (
  <Card className="p-4 sm:p-5">
    <div className="flex items-center gap-3">
      <Skeleton className="size-10 rounded-full shrink-0" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-3.5 w-40" />
        <Skeleton className="h-3 w-28" />
      </div>
    </div>
    <div className="mt-4 space-y-2">
      <Skeleton className="h-3.5 w-full" />
      <Skeleton className="h-3.5 w-4/5" />
    </div>
    <Skeleton className="mt-4 aspect-[16/9] w-full rounded-xl" />
  </Card>
);

const HomePage = () => {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const {
    posts,
    hasMore,
    loading,
    loadingMore,
    error,
    fetchPosts,
    fetchMorePosts,
  } = usePostStore();

  const {
    friends,
    suggestions,
    fetchFriends,
    fetchSuggestions,
    sendRequest,
  } = useFriendStore();
  const onlineUsers = useSocketStore((s) => s.onlineUsers);
  const conversations = useChatStore((s) => s.conversations);
  const selectConversation = useChatStore((s) => s.selectConversation);

  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchPosts();
    if (friends.length === 0) fetchFriends();
    if (suggestions.length === 0) fetchSuggestions();
  }, [fetchPosts, fetchFriends, fetchSuggestions, friends.length, suggestions.length]);

  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          fetchMorePosts();
        }
      },
      { rootMargin: "240px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, fetchMorePosts]);

  const onlineFriends = useMemo(
    () => friends.filter((f) => onlineUsers.includes(f._id)),
    [friends, onlineUsers],
  );

  const handleQuickChat = (friend: FriendUser) => {
    if (!currentUser) return;
    const existing = conversations.find(
      (c) =>
        c.type === "direct" &&
        c.participants.some((p) => p._id === friend._id),
    );
    if (existing) {
      selectConversation(existing);
    } else {
      const draft: Conversation = {
        _id: `draft-${friend._id}`,
        type: "direct",
        participants: [
          {
            _id: currentUser._id,
            username: currentUser.username,
            fullName: currentUser.fullName,
            avatarUrl: currentUser.avatarUrl ?? null,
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
      };
      selectConversation(draft);
    }
    navigate("/chat");
  };

  return (
    <div className="mx-auto flex w-full max-w-[1280px] gap-8 px-4 py-6 sm:px-6 lg:px-8">
      {/* Main Feed Column */}
      <div className="mx-auto flex min-w-0 flex-1 max-w-[740px] flex-col gap-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Bảng tin
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Cập nhật mới nhất từ cộng đồng UITSocial
            </p>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="default"
            disabled={loading}
            onClick={() => fetchPosts(true)}
            aria-label="Làm mới bảng tin"
            className="text-muted-foreground hover:text-foreground"
          >
            <RefreshCw
              className={`size-4 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">Làm mới</span>
          </Button>
        </div>

        <CreatePostBox />

        {error ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => fetchPosts(true)}
            >
              Thử lại
            </Button>
          </div>
        ) : null}

        {loading && posts.length === 0 ? (
          <div aria-busy="true" className="space-y-5">
            <PostCardSkeleton />
            <PostCardSkeleton />
          </div>
        ) : posts.length === 0 && !error ? (
          <EmptyState
            icon={<Newspaper className="size-6" />}
            title="Chưa có bài viết nào"
            description="Hãy là người đầu tiên chia sẻ khoảnh khắc hoặc câu chuyện của bạn hôm nay!"
          />
        ) : (
          <div className="space-y-5">
            {posts.map((post) => (
              <PostCard key={post._id} post={post} />
            ))}

            {loadingMore ? (
              <div aria-busy="true">
                <PostCardSkeleton />
              </div>
            ) : null}

            {hasMore ? (
              <div ref={loadMoreRef} className="h-2" />
            ) : (
              <p className="py-4 text-center text-sm text-muted-foreground">
                Bạn đã xem hết tất cả bài viết hiện có.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Right Discovery & Contacts Rail (Desktop xl+) */}
      <aside
        aria-label="Hoạt động và gợi ý"
        className="hidden xl:flex w-80 2xl:w-88 shrink-0 flex-col gap-5"
      >
        <div className="sticky top-[calc(var(--topbar-height)+1.5rem)] space-y-5">
          {/* Online Friends */}
          <Card className="p-5">
            <div className="mb-3.5 flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-foreground">
                Đang hoạt động
              </h2>
              <span className="rounded-full bg-success/15 px-2.5 py-0.5 text-xs font-semibold text-success">
                {onlineFriends.length}
              </span>
            </div>

            {onlineFriends.length === 0 ? (
              <p className="py-3 text-sm text-muted-foreground">
                Hiện chưa có bạn bè nào đang trực tuyến.
              </p>
            ) : (
              <div className="space-y-1.5">
                {onlineFriends.slice(0, 6).map((f) => (
                  <button
                    key={f._id}
                    type="button"
                    onClick={() => handleQuickChat(f)}
                    className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-smooth hover:bg-muted"
                  >
                    <div className="relative shrink-0">
                      <UserAvatar
                        type="card"
                        name={f.fullName}
                        avatarUrl={f.avatarUrl}
                      />
                      <StatusBadge status="online" />
                    </div>
                    <span className="truncate text-[15px] font-medium text-foreground">
                      {f.fullName}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Card>

          {/* Friend Suggestions */}
          <Card className="p-5">
            <div className="mb-3.5 flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-foreground">
                Gợi ý kết bạn
              </h2>
              <Link
                to="/friends"
                className="text-xs font-semibold text-primary hover:underline"
              >
                Xem tất cả
              </Link>
            </div>

            {suggestions.length === 0 ? (
              <div className="flex flex-col items-center py-5 text-center">
                <Users
                  className="mb-2 size-7 text-muted-foreground/50"
                  aria-hidden="true"
                />
                <p className="text-sm text-muted-foreground">
                  Chưa có gợi ý kết bạn mới.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {suggestions.slice(0, 4).map((u) => (
                  <div
                    key={u._id}
                    className="flex items-center justify-between gap-2.5"
                  >
                    <Link
                      to={`/profile/${u.username || u._id}`}
                      className="flex min-w-0 items-center gap-3"
                    >
                      <UserAvatar
                        type="card"
                        name={u.fullName}
                        avatarUrl={u.avatarUrl}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-medium text-foreground hover:text-primary transition-smooth">
                          {u.fullName}
                        </p>
                        {u.mutualFriendsCount > 0 ? (
                          <p className="text-xs text-muted-foreground">
                            {u.mutualFriendsCount} bạn chung
                          </p>
                        ) : u.username ? (
                          <p className="truncate text-xs text-muted-foreground">
                            @{u.username}
                          </p>
                        ) : null}
                      </div>
                    </Link>

                    <Button
                      type="button"
                      variant="secondary"
                      size="icon-sm"
                      onClick={() => sendRequest(u._id)}
                      title={`Kết bạn với ${u.fullName}`}
                      aria-label={`Kết bạn với ${u.fullName}`}
                      className="shrink-0 rounded-full"
                    >
                      <UserPlus className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </aside>
    </div>
  );
};

export default HomePage;
