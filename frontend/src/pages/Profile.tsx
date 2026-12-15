import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  BadgeCheck,
  Ban,
  CalendarDays,
  Lock,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Newspaper,
  Pencil,
  PenSquare,
  Sparkles,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  UserX,
} from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import { usePostStore, type UserPostsBucket } from "@/stores/usePostStore";
import { userService, type ProfileResult } from "@/services/userService";
import { cn, extractApiErrorMessage } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import UserAvatar from "@/components/profile/UserAvatar";
import { EditProfileModal } from "@/components/profile/EditProfileModal";
import { PostCard } from "@/components/post/PostCard";
import { CreatePostModal } from "@/components/post/CreatePostModal";

type ProfileTab = "posts" | "about" | "friends";

const EMPTY_BUCKET: UserPostsBucket = {
  items: [],
  nextCursor: null,
  hasMore: false,
  loading: false,
  loadingMore: false,
};

const GENDER_LABELS: Record<string, string> = {
  male: "Nam",
  female: "Nữ",
  other: "Khác",
};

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
  const fetchUserPosts = usePostStore((s) => s.fetchUserPosts);
  const fetchMoreUserPosts = usePostStore((s) => s.fetchMoreUserPosts);
  const {
    friends,
    sentRequests,
    receivedRequests,
    fetchFriends,
    fetchRequests,
    sendRequest,
    acceptRequest,
    declineRequest,
    cancelRequest,
    unfriend,
  } = useFriendStore();
  const openDirectChat = useChatStore((s) => s.openDirectChat);

  const [profile, setProfile] = useState<ProfileResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ProfileTab>("posts");
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [blockDialogOpen, setBlockDialogOpen] = useState(false);
  const [unfriendDialogOpen, setUnfriendDialogOpen] = useState(false);

  const loadMoreRef = useRef<HTMLDivElement>(null);

  const targetIdentifier = identifier || currentUser?.username || currentUser?._id;
  const profileUserId = profile?.user._id ?? "";

  const userPostsBucket = usePostStore((s) =>
    profileUserId ? (s.profilePostsByUser[profileUserId] ?? EMPTY_BUCKET) : EMPTY_BUCKET,
  );
  const userPosts = userPostsBucket.items;

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      if (!targetIdentifier) return;
      setLoading(true);
      setError(null);
      setActiveTab("posts");

      try {
        const result = await userService.getUserProfile(targetIdentifier);
        if (!cancelled) {
          setProfile(result);
          if (!result.isLockedPrivate) {
            void fetchUserPosts(result.user._id, true);
          }
        }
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
    if (friends.length === 0) void fetchFriends();
    if (sentRequests.length === 0 && receivedRequests.length === 0) {
      void fetchRequests();
    }

    return () => {
      cancelled = true;
    };
  }, [
    targetIdentifier,
    fetchUserPosts,
    fetchFriends,
    fetchRequests,
    friends.length,
    sentRequests.length,
    receivedRequests.length,
  ]);

  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || !profileUserId || !userPostsBucket.hasMore || activeTab !== "posts") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void fetchMoreUserPosts(profileUserId);
        }
      },
      { rootMargin: "240px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [profileUserId, userPostsBucket.hasMore, activeTab, fetchMoreUserPosts]);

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

  const { user, isOwnProfile, isLockedPrivate, friendsCount, postsCount } = profile;
  const isFriend = friends.some((f) => f._id === user._id) || profile.isFriend;
  const sentRequest = sentRequests.find((r) => r.to?._id === user._id);
  const receivedRequest = receivedRequests.find((r) => r.from?._id === user._id);

  const locationText = [user.location?.city, user.location?.country]
    .filter(Boolean)
    .join(", ");

  const displayedPostsCount = Math.max(postsCount, userPosts.length);
  const displayedFriendsCount = isOwnProfile ? friends.length : friendsCount;

  const runAction = async (key: string, fn: () => Promise<void>) => {
    if (busyAction) return;
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenChat = () => {
    if (!openDirectChat(user)) {
      navigate("/chat");
    }
  };

  const handleConfirmBlock = async () => {
    await runAction("block", async () => {
      try {
        await userService.blockUser(user._id);
        toast.success(`Đã chặn ${user.fullName}`);
        setBlockDialogOpen(false);
        void fetchFriends();
        void fetchRequests();
        navigate("/", { replace: true });
      } catch (err) {
        toast.error(extractApiErrorMessage(err, "Không thể chặn người dùng này."));
      }
    });
  };

  const handleConfirmUnfriend = async () => {
    await runAction("unfriend", async () => {
      await unfriend(user._id);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              isFriend: false,
              friendsCount: Math.max(0, prev.friendsCount - 1),
            }
          : prev,
      );
      setUnfriendDialogOpen(false);
    });
  };

  const tabs: { key: ProfileTab; label: string; count?: number }[] = [
    { key: "posts", label: "Bài viết", count: displayedPostsCount },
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
          {/* Avatar + Primary Actions */}
          <div className="-mt-12 sm:-mt-14 flex flex-wrap items-end justify-between gap-4">
            <div className="rounded-full bg-card p-1 shadow-sm">
              <UserAvatar
                type="profile"
                name={user.fullName}
                avatarUrl={user.avatarUrl}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              {isOwnProfile ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditOpen(true)}
                  >
                    <Pencil className="size-4" aria-hidden="true" />
                    <span>Chỉnh sửa hồ sơ</span>
                  </Button>
                  <Button type="button" onClick={() => setCreateOpen(true)}>
                    <PenSquare className="size-4" aria-hidden="true" />
                    <span>Tạo bài viết</span>
                  </Button>
                </>
              ) : (
                <>
                  {isFriend ? (
                    <Button type="button" onClick={handleOpenChat}>
                      <MessageCircle className="size-4" aria-hidden="true" />
                      <span>Nhắn tin</span>
                    </Button>
                  ) : receivedRequest ? (
                    <>
                      <Button
                        type="button"
                        loading={busyAction === "accept"}
                        onClick={() =>
                          void runAction("accept", async () => {
                            await acceptRequest(receivedRequest._id);
                            const refreshed = await userService.getUserProfile(
                              user.username || user._id,
                            );
                            setProfile(refreshed);
                            if (!refreshed.isLockedPrivate) {
                              void fetchUserPosts(refreshed.user._id, true);
                            }
                          })
                        }
                      >
                        <UserCheck className="size-4" aria-hidden="true" />
                        <span>Chấp nhận</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        loading={busyAction === "decline"}
                        onClick={() =>
                          void runAction("decline", () =>
                            declineRequest(receivedRequest._id),
                          )
                        }
                      >
                        <UserX className="size-4" aria-hidden="true" />
                        <span>Từ chối</span>
                      </Button>
                    </>
                  ) : sentRequest ? (
                    <Button
                      type="button"
                      variant="secondary"
                      loading={busyAction === "cancel"}
                      onClick={() =>
                        void runAction("cancel", () => cancelRequest(sentRequest._id))
                      }
                    >
                      <UserX className="size-4" aria-hidden="true" />
                      <span>Thu hồi lời mời</span>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      loading={busyAction === "send"}
                      onClick={() =>
                        void runAction("send", () => sendRequest(user._id))
                      }
                    >
                      <UserPlus className="size-4" aria-hidden="true" />
                      <span>Thêm bạn bè</span>
                    </Button>
                  )}

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Tùy chọn hồ sơ"
                      >
                        <MoreHorizontal className="size-4" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      {isFriend ? (
                        <DropdownMenuItem
                          onSelect={() => setUnfriendDialogOpen(true)}
                        >
                          <UserMinus aria-hidden="true" />
                          <span>Hủy kết bạn</span>
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => setBlockDialogOpen(true)}
                      >
                        <Ban aria-hidden="true" />
                        <span>Chặn người dùng</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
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

            {/* Stats — Pure 2-way Friends & Posts */}
            <div className="mt-4 flex flex-wrap items-center gap-5 border-t border-border pt-4 text-sm">
              <div>
                <span className="font-semibold text-foreground">
                  {displayedPostsCount}
                </span>{" "}
                <span className="text-muted-foreground">Bài viết</span>
              </div>
              <div>
                <span className="font-semibold text-foreground">
                  {displayedFriendsCount}
                </span>{" "}
                <span className="text-muted-foreground">Bạn bè</span>
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Private Lock State */}
      {isLockedPrivate ? (
        <EmptyState
          icon={<Lock className="size-6" />}
          title="Tài khoản này đang ở chế độ riêng tư"
          description="Kết bạn với tài khoản này để xem thông tin chi tiết và bài viết."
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
            userPostsBucket.loading && userPosts.length === 0 ? (
              <div className="mx-auto max-w-[640px] space-y-4" aria-busy="true">
                <Card className="p-5">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="mt-3 h-24 w-full rounded-xl" />
                </Card>
              </div>
            ) : userPosts.length === 0 ? (
              <EmptyState
                icon={<Newspaper className="size-6" />}
                title="Chưa có bài viết nào"
                description={
                  isOwnProfile
                    ? "Chia sẻ bài viết đầu tiên của bạn với cộng đồng UITSocial."
                    : `${user.fullName} chưa đăng bài viết nào bạn có thể xem.`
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
                {userPostsBucket.loadingMore ? (
                  <Card className="p-5" aria-busy="true">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="mt-3 h-20 w-full rounded-xl" />
                  </Card>
                ) : null}
                {userPostsBucket.hasMore ? (
                  <div ref={loadMoreRef} className="h-2" />
                ) : null}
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
                      {GENDER_LABELS[user.gender] ?? user.gender}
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
        <>
          <CreatePostModal open={createOpen} onOpenChange={setCreateOpen} />
          <EditProfileModal
            open={editOpen}
            onOpenChange={setEditOpen}
            user={user}
            onUpdated={(updatedUser) =>
              setProfile((prev) => (prev ? { ...prev, user: updatedUser } : prev))
            }
          />
        </>
      ) : (
        <>
          <ConfirmDialog
            open={unfriendDialogOpen}
            onOpenChange={setUnfriendDialogOpen}
            title={`Hủy kết bạn với ${user.fullName}?`}
            description="Bạn sẽ không thể nhắn tin trực tiếp cho đến khi hai bạn kết bạn trở lại."
            confirmLabel="Hủy kết bạn"
            loading={busyAction === "unfriend"}
            onConfirm={handleConfirmUnfriend}
          />
          <ConfirmDialog
            open={blockDialogOpen}
            onOpenChange={setBlockDialogOpen}
            title={`Chặn ${user.fullName}?`}
            description="Người này sẽ bị hủy kết bạn (nếu có) và hai bạn sẽ không còn nhìn thấy hồ sơ, bài viết hay nhắn tin cho nhau."
            confirmLabel="Chặn người dùng"
            loading={busyAction === "block"}
            onConfirm={handleConfirmBlock}
          />
        </>
      )}
    </div>
  );
};

export default Profile;
