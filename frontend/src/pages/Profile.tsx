import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  BadgeCheck,
  CalendarDays,
  Lock,
  MapPin,
  MessageCircle,
  Newspaper,
  PenSquare,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import { usePostStore } from "@/stores/usePostStore";
import { userService, type ProfileResult } from "@/services/userService";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import UserAvatar from "@/components/profile/UserAvatar";
import { PostCard } from "@/components/post/PostCard";
import { CreatePostModal } from "@/components/post/CreatePostModal";

type ProfileTab = "posts" | "about" | "friends";

const joinDateFmt = new Intl.DateTimeFormat("vi-VN", {
  month: "long",
  year: "numeric",
});

const ProfileSkeleton = () => (
  <div aria-busy="true" className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
    <Card className="overflow-hidden">
      <Skeleton className="aspect-[3/1] w-full rounded-none" />
      <div className="px-6 pb-6">
        <div className="-mt-12 flex items-end justify-between">
          <Skeleton className="size-24 sm:size-28 rounded-full border-4 border-card" />
          <Skeleton className="h-9 w-28 rounded-lg" />
        </div>
        <div className="mt-4 space-y-2">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      </div>
    </Card>
  </div>
);

const Profile = () => {
  const { identifier } = useParams<{ identifier?: string }>();
  const navigate = useNavigate();

  const currentUser = useAuthStore((s) => s.user);
  const posts = usePostStore((s) => s.posts);
  const fetchPosts = usePostStore((s) => s.fetchPosts);
  const {
    friends,
    sentRequests,
    fetchFriends,
    fetchRequests,
    sendRequest,
  } = useFriendStore();
  const openDirectChat = useChatStore((s) => s.openDirectChat);

  const [profile, setProfile] = useState<ProfileResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ProfileTab>("posts");
  const [createOpen, setCreateOpen] = useState(false);
  const [sendingRequest, setSendingRequest] = useState(false);

  const targetIdentifier = identifier || currentUser?.username || currentUser?._id;

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      if (!targetIdentifier) return;
      setLoading(true);
      setError(null);
      setActiveTab("posts");

      try {
        const result = await userService.getUserProfile(targetIdentifier);
        if (!cancelled) setProfile(result);
      } catch {
        if (!cancelled) {
          setProfile(null);
          setError("Không tìm thấy hồ sơ người dùng này.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    fetchPosts();
    if (friends.length === 0) fetchFriends();
    if (sentRequests.length === 0) fetchRequests();

    return () => {
      cancelled = true;
    };
  }, [targetIdentifier, fetchPosts, fetchFriends, fetchRequests, friends.length, sentRequests.length]);

  const userPosts = useMemo(() => {
    const uid = profile?.user._id;
    if (!uid) return [];
    return posts.filter((p) => {
      const authorId = typeof p.userId === "string" ? p.userId : p.userId._id;
      return authorId === uid;
    });
  }, [posts, profile?.user._id]);

  if (loading) return <ProfileSkeleton />;

  if (error || !profile) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6">
        <EmptyState
          title="Không tìm thấy hồ sơ"
          description={error || "Người dùng này không tồn tại hoặc đã bị xóa."}
          action={
            <Button type="button" onClick={() => navigate("/")}>
              Quay về trang chủ
            </Button>
          }
        />
      </div>
    );
  }

  const { user, isOwnProfile, isLockedPrivate } = profile;
  const isFriend = friends.some((f) => f._id === user._id);
  const hasSentRequest = sentRequests.some((r) => r.to?._id === user._id);

  const locationText = [user.location?.city, user.location?.country]
    .filter(Boolean)
    .join(", ");

  const handleOpenChat = () => {
    if (!openDirectChat(user)) {
      navigate("/chat");
    }
  };

  const handleSendFriendRequest = async () => {
    if (sendingRequest) return;
    setSendingRequest(true);
    try {
      await sendRequest(user._id);
    } finally {
      setSendingRequest(false);
    }
  };

  const tabs: { key: ProfileTab; label: string; count?: number }[] = [
    { key: "posts", label: "Bài viết", count: userPosts.length },
    { key: "about", label: "Giới thiệu" },
    ...(isOwnProfile
      ? [{ key: "friends" as const, label: "Bạn bè", count: friends.length }]
      : []),
  ];

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:px-6">
      {/* Hero Profile Card */}
      <Card className="overflow-hidden">
        {/* Cover */}
        <div className="relative aspect-[3/1] max-h-56 w-full bg-gradient-to-br from-primary/20 via-accent-teal/15 to-muted">
          {user.coverPhotoUrl ? (
            <img
              src={user.coverPhotoUrl}
              alt={`Ảnh bìa của ${user.fullName}`}
              className="h-full w-full object-cover"
            />
          ) : null}
        </div>

        <div className="px-5 pb-6 sm:px-6">
          {/* Avatar + Primary Action */}
          <div className="-mt-12 sm:-mt-14 flex flex-wrap items-end justify-between gap-4">
            <div className="rounded-full bg-card p-1 shadow-sm">
              <UserAvatar
                type="profile"
                name={user.fullName}
                avatarUrl={user.avatarUrl}
              />
            </div>

            <div className="flex items-center gap-2 pt-2">
              {isOwnProfile ? (
                <Button type="button" onClick={() => setCreateOpen(true)}>
                  <PenSquare className="size-4" aria-hidden="true" />
                  <span>Tạo bài viết</span>
                </Button>
              ) : isFriend ? (
                <Button type="button" onClick={handleOpenChat}>
                  <MessageCircle className="size-4" aria-hidden="true" />
                  <span>Nhắn tin</span>
                </Button>
              ) : hasSentRequest ? (
                <Button type="button" variant="secondary" disabled>
                  Đã gửi lời mời
                </Button>
              ) : (
                <Button
                  type="button"
                  loading={sendingRequest}
                  onClick={handleSendFriendRequest}
                >
                  <UserPlus className="size-4" aria-hidden="true" />
                  <span>Thêm bạn bè</span>
                </Button>
              )}
            </div>
          </div>

          {/* Identity */}
          <div className="mt-4">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                {user.fullName}
              </h1>
              {user.isVerified ? (
                <BadgeCheck
                  className="size-5 text-accent-teal"
                  aria-label="Tài khoản đã xác minh"
                />
              ) : null}
              {user.isPrivate ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  <Lock className="size-3" aria-hidden="true" />
                  Riêng tư
                </span>
              ) : null}
            </div>
            <p className="text-sm text-muted-foreground">@{user.username}</p>

            {!isLockedPrivate && user.bio ? (
              <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-foreground whitespace-pre-wrap">
                {user.bio}
              </p>
            ) : null}

            {/* Meta info */}
            {!isLockedPrivate ? (
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                {locationText ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-3.5" aria-hidden="true" />
                    <span>{locationText}</span>
                  </span>
                ) : null}
                {user.createdAt ? (
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays className="size-3.5" aria-hidden="true" />
                    <span>
                      Tham gia {joinDateFmt.format(new Date(user.createdAt))}
                    </span>
                  </span>
                ) : null}
              </div>
            ) : null}

            {/* Stats */}
            <div className="mt-4 flex flex-wrap items-center gap-5 border-t border-border pt-4 text-sm">
              <div>
                <span className="font-semibold text-foreground">
                  {user.followersCount ?? 0}
                </span>{" "}
                <span className="text-muted-foreground">Người theo dõi</span>
              </div>
              <div>
                <span className="font-semibold text-foreground">
                  {user.followingCount ?? 0}
                </span>{" "}
                <span className="text-muted-foreground">Đang theo dõi</span>
              </div>
              {isOwnProfile ? (
                <div>
                  <span className="font-semibold text-foreground">
                    {friends.length}
                  </span>{" "}
                  <span className="text-muted-foreground">Bạn bè</span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </Card>

      {/* Private Lock State */}
      {isLockedPrivate ? (
        <EmptyState
          icon={<Lock className="size-6" />}
          title="Tài khoản này đang ở chế độ riêng tư"
          description="Bạn cần theo dõi tài khoản này để xem thông tin chi tiết và bài viết."
        />
      ) : (
        <>
          {/* Profile Tabs */}
          <div
            role="tablist"
            aria-label="Nội dung hồ sơ"
            className="flex items-center gap-1.5 border-b border-border pb-3"
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.key)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-smooth",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.count !== undefined ? (
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-semibold",
                        active
                          ? "bg-white/20 text-primary-foreground"
                          : "bg-card text-foreground",
                      )}
                    >
                      {tab.count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {activeTab === "posts" ? (
            userPosts.length === 0 ? (
              <EmptyState
                icon={<Newspaper className="size-6" />}
                title="Chưa có bài viết nào"
                description={
                  isOwnProfile
                    ? "Chia sẻ bài viết đầu tiên của bạn với cộng đồng UITSocial."
                    : `${user.fullName} chưa đăng bài viết công khai nào.`
                }
                action={
                  isOwnProfile ? (
                    <Button type="button" onClick={() => setCreateOpen(true)}>
                      Tạo bài viết ngay
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="mx-auto max-w-[640px] space-y-4">
                {userPosts.map((post) => (
                  <PostCard key={post._id} post={post} />
                ))}
              </div>
            )
          ) : null}

          {activeTab === "about" ? (
            <Card className="space-y-4 p-5">
              <h2 className="text-base font-semibold text-foreground">
                Thông tin giới thiệu
              </h2>

              <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">
                    Họ và tên
                  </dt>
                  <dd className="mt-0.5 font-medium text-foreground">
                    {user.fullName}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">
                    Tên người dùng
                  </dt>
                  <dd className="mt-0.5 font-medium text-foreground">
                    @{user.username}
                  </dd>
                </div>
                {user.gender ? (
                  <div>
                    <dt className="text-xs font-medium text-muted-foreground">
                      Giới tính
                    </dt>
                    <dd className="mt-0.5 font-medium text-foreground">
                      {user.gender}
                    </dd>
                  </div>
                ) : null}
                {locationText ? (
                  <div>
                    <dt className="text-xs font-medium text-muted-foreground">
                      Địa điểm
                    </dt>
                    <dd className="mt-0.5 font-medium text-foreground">
                      {locationText}
                    </dd>
                  </div>
                ) : null}
              </dl>

              {user.interests && user.interests.length > 0 ? (
                <div className="border-t border-border pt-4">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <Sparkles className="size-3.5" aria-hidden="true" />
                    Sở thích
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {user.interests.map((interest) => (
                      <span
                        key={interest}
                        className="rounded-full bg-secondary px-3 py-1 text-xs font-medium text-secondary-foreground"
                      >
                        {interest}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </Card>
          ) : null}

          {activeTab === "friends" && isOwnProfile ? (
            friends.length === 0 ? (
              <EmptyState
                icon={<Users className="size-6" />}
                title="Chưa có bạn bè nào"
                description="Khám phá danh sách gợi ý để bắt đầu kết nối."
                action={
                  <Button type="button" asChild>
                    <Link to="/friends">Tìm bạn bè</Link>
                  </Button>
                }
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {friends.map((f) => (
                  <Card
                    key={f._id}
                    className="p-3.5 transition-smooth hover:border-primary/30"
                  >
                    <Link
                      to={`/profile/${f.username || f._id}`}
                      className="flex items-center gap-3"
                    >
                      <UserAvatar
                        type="card"
                        name={f.fullName}
                        avatarUrl={f.avatarUrl}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground hover:text-primary transition-smooth">
                          {f.fullName}
                        </p>
                        {f.username ? (
                          <p className="truncate text-xs text-muted-foreground">
                            @{f.username}
                          </p>
                        ) : null}
                      </div>
                    </Link>
                  </Card>
                ))}
              </div>
            )
          ) : null}
        </>
      )}

      {isOwnProfile ? (
        <CreatePostModal open={createOpen} onOpenChange={setCreateOpen} />
      ) : null}
    </div>
  );
};

export default Profile;
