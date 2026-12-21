import { useEffect, useMemo, useRef } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  AlertCircle,
  Clock,
  Hash,
  Newspaper,
  RefreshCw,
  Search,
  Sparkles,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import { usePostStore } from "@/stores/usePostStore";
import { useSocketStore } from "@/stores/useSocketStore";
import type { FeedSort } from "@/services/postService";
import type { FriendUser } from "@/types/friend";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { CreatePostBox } from "@/components/post/CreatePostBox";
import { PostCard } from "@/components/post/PostCard";
import UserAvatar from "@/components/profile/UserAvatar";
import StatusBadge from "@/components/chat/StatusBadge";

const FEED_TABS: { key: FeedSort; label: string; icon: typeof Sparkles }[] = [
  { key: "ranked", label: "Dành cho bạn", icon: Sparkles },
  { key: "latest", label: "Mới nhất", icon: Clock },
];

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
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTag = searchParams.get("tag")?.trim() || "";
  const activeQuery = searchParams.get("q")?.trim() || "";
  const activeSort: FeedSort =
    searchParams.get("sort") === "latest" ? "latest" : "ranked";

  const posts = usePostStore((s) => s.posts);
  const hasMore = usePostStore((s) => s.hasMore);
  const loading = usePostStore((s) => s.loading);
  const loadingMore = usePostStore((s) => s.loadingMore);
  const error = usePostStore((s) => s.error);
  const focusTarget = usePostStore((s) => s.focusTarget);
  const fetchPosts = usePostStore((s) => s.fetchPosts);
  const fetchMorePosts = usePostStore((s) => s.fetchMorePosts);
  const ensurePostLoaded = usePostStore((s) => s.ensurePostLoaded);
  const setFocusTarget = usePostStore((s) => s.setFocusTarget);

  const friends = useFriendStore((s) => s.friends);
  const suggestions = useFriendStore((s) => s.suggestions);
  const fetchFriends = useFriendStore((s) => s.fetchFriends);
  const fetchSuggestions = useFriendStore((s) => s.fetchSuggestions);
  const sendRequest = useFriendStore((s) => s.sendRequest);
  const onlineUsers = useSocketStore((s) => s.onlineUsers);
  const openDirectChat = useChatStore((s) => s.openDirectChat);

  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void fetchPosts(false, {
      sort: activeSort,
      ...(activeTag ? { tag: activeTag } : {}),
      ...(activeQuery ? { q: activeQuery } : {}),
    });
    if (friends.length === 0) fetchFriends();
    if (suggestions.length === 0) fetchSuggestions();
  }, [
    activeSort,
    activeTag,
    activeQuery,
    fetchPosts,
    fetchFriends,
    fetchSuggestions,
    friends.length,
    suggestions.length,
  ]);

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
  }, [hasMore, posts.length, fetchMorePosts]);

  useEffect(() => {
    if (!focusTarget || loading) return;
    let cancelled = false;

    const alreadyLoaded = usePostStore
      .getState()
      .posts.some((p) => p._id === focusTarget.postId);

    if (alreadyLoaded) {
      requestAnimationFrame(() => {
        document
          .getElementById(`post-${focusTarget.postId}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      if (!focusTarget.openComments) setFocusTarget(null);
      return;
    }

    void (async () => {
      const targetPost = await ensurePostLoaded(focusTarget.postId);
      if (cancelled) return;
      if (!targetPost) {
        setFocusTarget(null);
        return;
      }
      requestAnimationFrame(() => {
        document
          .getElementById(`post-${focusTarget.postId}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      if (!focusTarget.openComments) {
        setFocusTarget(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [focusTarget, loading, ensurePostLoaded, setFocusTarget]);

  const onlineFriends = useMemo(
    () => friends.filter((f) => onlineUsers.includes(f._id)),
    [friends, onlineUsers],
  );

  const handleQuickChat = (friend: FriendUser) => {
    if (!openDirectChat(friend)) {
      navigate("/chat");
    }
  };

  const handleSortChange = (nextSort: FeedSort) => {
    if (nextSort === activeSort) return;
    const next = new URLSearchParams(searchParams);
    if (nextSort === "latest") {
      next.set("sort", "latest");
    } else {
      next.delete("sort");
    }
    setSearchParams(next);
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
              {activeSort === "ranked"
                ? "Ưu tiên bài viết nổi bật và từ bạn bè"
                : "Cập nhật mới nhất từ cộng đồng UITSocial"}
            </p>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="default"
            disabled={loading}
            onClick={() =>
              void fetchPosts(true, {
                sort: activeSort,
                ...(activeTag ? { tag: activeTag } : {}),
                ...(activeQuery ? { q: activeQuery } : {}),
              })
            }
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

        <div
          role="tablist"
          aria-label="Chế độ xem bảng tin"
          className="flex flex-wrap items-center gap-1.5 border-b border-border pb-3"
        >
          {FEED_TABS.map(({ key, label, icon: Icon }) => {
            const isActive = activeSort === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleSortChange(key)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-smooth outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isActive
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground",
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {activeTag || activeQuery ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary/5 px-4 py-2.5 text-sm">
            <span className="flex items-center gap-2 font-medium text-foreground">
              {activeTag ? (
                <>
                  <Hash className="size-4 text-primary" aria-hidden="true" />
                  <span>Bài viết gắn thẻ #{activeTag}</span>
                </>
              ) : (
                <>
                  <Search className="size-4 text-primary" aria-hidden="true" />
                  <span>Kết quả tìm kiếm cho &ldquo;{activeQuery}&rdquo;</span>
                </>
              )}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() =>
                setSearchParams(activeSort === "latest" ? { sort: "latest" } : {})
              }
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
              <span>Xóa bộ lọc</span>
            </Button>
          </div>
        ) : null}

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
                        {u.sharedClasses && u.sharedClasses.length > 0 ? (
                          <p className="truncate text-xs font-medium text-primary">
                            {u.sharedClasses.length === 1
                              ? `Cùng lớp ${u.sharedClasses[0]}`
                              : `Cùng ${u.sharedClasses.length} lớp (${u.sharedClasses[0]})`}
                            {u.mutualFriendsCount > 0
                              ? ` · ${u.mutualFriendsCount} bạn chung`
                              : ""}
                          </p>
                        ) : u.mutualFriendsCount > 0 ? (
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
