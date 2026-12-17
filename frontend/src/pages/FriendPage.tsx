import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  Clock,
  MessageCircle,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  UserX,
  X,
} from "lucide-react";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import { useSocketStore } from "@/stores/useSocketStore";
import type { FriendUser } from "@/types/friend";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import UserAvatar from "@/components/profile/UserAvatar";
import StatusBadge from "@/components/chat/StatusBadge";

type FriendTab = "suggestions" | "requests" | "friends";

const matchesKeyword = (
  u: { fullName?: string; username?: string } | undefined,
  normalizedKeyword: string,
) =>
  !normalizedKeyword ||
  (u?.fullName?.toLowerCase() ?? "").includes(normalizedKeyword) ||
  (u?.username?.toLowerCase() ?? "").includes(normalizedKeyword);

const FriendGridSkeleton = () => (
  <div
    aria-busy="true"
    className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
  >
    {Array.from({ length: 6 }).map((_, idx) => (
      <Card key={idx} className="p-4">
        <div className="flex items-center gap-3">
          <Skeleton className="size-11 rounded-full shrink-0" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
        <Skeleton className="mt-4 h-9 w-full rounded-lg" />
      </Card>
    ))}
  </div>
);

const FriendPage = () => {
  const [activeTab, setActiveTab] = useState<FriendTab>("suggestions");
  const [keyword, setKeyword] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [unfriendTarget, setUnfriendTarget] = useState<FriendUser | null>(null);
  const navigate = useNavigate();

  const onlineUsers = useSocketStore((s) => s.onlineUsers);
  const openDirectChat = useChatStore((s) => s.openDirectChat);

  const {
    friends,
    receivedRequests,
    sentRequests,
    suggestions,
    friendsLoading,
    requestsLoading,
    suggestionsLoading,
    fetchFriends,
    fetchRequests,
    fetchSuggestions,
    sendRequest,
    acceptRequest,
    declineRequest,
    cancelRequest,
    unfriend,
  } = useFriendStore();

  useEffect(() => {
    fetchSuggestions();
    fetchRequests();
    fetchFriends();
  }, [fetchSuggestions, fetchRequests, fetchFriends]);

  const normalizedKeyword = keyword.trim().toLowerCase();

  const filteredSuggestions = useMemo(
    () => suggestions.filter((u) => matchesKeyword(u, normalizedKeyword)),
    [suggestions, normalizedKeyword],
  );

  const filteredReceived = useMemo(
    () => receivedRequests.filter((r) => matchesKeyword(r.from, normalizedKeyword)),
    [receivedRequests, normalizedKeyword],
  );

  const filteredSent = useMemo(
    () => sentRequests.filter((r) => matchesKeyword(r.to, normalizedKeyword)),
    [sentRequests, normalizedKeyword],
  );

  const filteredFriends = useMemo(
    () => friends.filter((f) => matchesKeyword(f, normalizedKeyword)),
    [friends, normalizedKeyword],
  );

  const handleOpenChat = (friend: FriendUser) => {
    if (!openDirectChat(friend)) {
      navigate("/chat");
    }
  };

  const runAction = async (id: string, fn: () => Promise<void>) => {
    if (busyId) return;
    setBusyId(id);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  };

  const tabs: {
    key: FriendTab;
    label: string;
    icon: typeof Users;
    count: number;
    highlight?: boolean;
  }[] = [
    {
      key: "suggestions",
      label: "Gợi ý",
      icon: UserPlus,
      count: suggestions.length,
    },
    {
      key: "requests",
      label: "Lời mời",
      icon: Clock,
      count: receivedRequests.length,
      highlight: receivedRequests.length > 0,
    },
    {
      key: "friends",
      label: "Bạn bè",
      icon: Users,
      count: friends.length,
    },
  ];

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      {/* Header + Search */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Bạn bè
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Quản lý kết nối, phản hồi lời mời và khám phá bạn bè mới trên UITSocial
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Tìm theo tên hoặc @username..."
            aria-label="Tìm kiếm bạn bè"
            className="rounded-full pl-9 pr-9"
          />
          {keyword ? (
            <button
              type="button"
              onClick={() => setKeyword("")}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Segmented Tabs */}
      <div
        role="tablist"
        aria-label="Danh mục bạn bè"
        className="mb-6 flex flex-wrap items-center gap-1.5 border-b border-border pb-3"
      >
        {tabs.map(({ key, label, icon: Icon, count, highlight }) => {
          const isActive = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(key)}
              className={cn(
                "inline-flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-smooth outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isActive
                  ? "bg-primary text-primary-foreground shadow-2xs"
                  : "bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              <span>{label}</span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs font-semibold",
                  isActive
                    ? "bg-white/20 text-primary-foreground"
                    : highlight
                      ? "bg-engagement text-white"
                      : "bg-card text-foreground",
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Suggestions */}
      {activeTab === "suggestions" ? (
        suggestionsLoading && suggestions.length === 0 ? (
          <FriendGridSkeleton />
        ) : filteredSuggestions.length === 0 ? (
          <EmptyState
            icon={<UserPlus className="size-6" />}
            title="Chưa có gợi ý phù hợp"
            description={
              keyword
                ? "Thử tìm với tên hoặc @username khác."
                : "Hiện chưa có gợi ý kết bạn mới cho bạn."
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredSuggestions.map((u) => (
              <Card
                key={u._id}
                className="flex flex-col justify-between p-4 transition-smooth hover:border-primary/30"
              >
                <Link
                  to={`/profile/${u.username || u._id}`}
                  className="flex items-center gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <UserAvatar
                    type="sidebar"
                    name={u.fullName}
                    avatarUrl={u.avatarUrl}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-foreground hover:text-primary transition-smooth">
                      {u.fullName}
                    </p>
                    {u.sharedClasses && u.sharedClasses.length > 0 ? (
                      <p className="mt-0.5 truncate text-xs font-medium text-primary">
                        {u.sharedClasses.length === 1
                          ? `Cùng lớp ${u.sharedClasses[0]}`
                          : `Cùng ${u.sharedClasses.length} lớp (${u.sharedClasses[0]})`}
                        {u.mutualFriendsCount > 0
                          ? ` · ${u.mutualFriendsCount} bạn chung`
                          : ""}
                      </p>
                    ) : (
                      <>
                        {u.username ? (
                          <p className="truncate text-xs text-muted-foreground">
                            @{u.username}
                          </p>
                        ) : null}
                        {u.mutualFriendsCount > 0 ? (
                          <p className="mt-0.5 text-xs font-medium text-accent-teal">
                            {u.mutualFriendsCount} bạn chung
                          </p>
                        ) : null}
                      </>
                    )}
                  </div>
                </Link>

                <Button
                  type="button"
                  loading={busyId === u._id}
                  onClick={() => runAction(u._id, () => sendRequest(u._id))}
                  className="mt-4 w-full"
                >
                  <UserPlus className="size-4" aria-hidden="true" />
                  <span>Thêm bạn bè</span>
                </Button>
              </Card>
            ))}
          </div>
        )
      ) : null}

      {/* TAB 2: Requests */}
      {activeTab === "requests" ? (
        requestsLoading &&
        receivedRequests.length === 0 &&
        sentRequests.length === 0 ? (
          <FriendGridSkeleton />
        ) : (
          <div className="space-y-8">
            <section>
              <h2 className="mb-3 text-base font-semibold text-foreground">
                Lời mời đã nhận ({filteredReceived.length})
              </h2>
              {filteredReceived.length === 0 ? (
                <EmptyState
                  icon={<Clock className="size-6" />}
                  title="Chưa có lời mời kết bạn nào"
                  description="Khi có người gửi lời mời kết bạn, bạn có thể chấp nhận hoặc từ chối ngay tại đây."
                  className="py-8"
                />
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredReceived.map((req) => (
                    <Card
                      key={req._id}
                      className="flex flex-col justify-between p-4"
                    >
                      <Link
                        to={`/profile/${req.from?.username || req.from?._id}`}
                        className="flex items-center gap-3"
                      >
                        <UserAvatar
                          type="sidebar"
                          name={req.from?.fullName ?? ""}
                          avatarUrl={req.from?.avatarUrl}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-foreground hover:text-primary transition-smooth">
                            {req.from?.fullName}
                          </p>
                          {req.from?.username ? (
                            <p className="truncate text-xs text-muted-foreground">
                              @{req.from.username}
                            </p>
                          ) : null}
                          {req.message ? (
                            <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                              &ldquo;{req.message}&rdquo;
                            </p>
                          ) : null}
                        </div>
                      </Link>

                      <div className="mt-4 flex gap-2">
                        <Button
                          type="button"
                          loading={busyId === `accept-${req._id}`}
                          onClick={() =>
                            runAction(`accept-${req._id}`, () =>
                              acceptRequest(req._id),
                            )
                          }
                          className="flex-1"
                        >
                          <UserCheck className="size-4" aria-hidden="true" />
                          <span>Chấp nhận</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          loading={busyId === `decline-${req._id}`}
                          onClick={() =>
                            runAction(`decline-${req._id}`, () =>
                              declineRequest(req._id),
                            )
                          }
                          className="flex-1 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          <UserX className="size-4" aria-hidden="true" />
                          <span>Từ chối</span>
                        </Button>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </section>

            <section>
              <h2 className="mb-3 text-base font-semibold text-foreground">
                Lời mời đã gửi ({filteredSent.length})
              </h2>
              {filteredSent.length === 0 ? (
                <EmptyState
                  title="Chưa có lời mời đang chờ"
                  description="Các lời mời kết bạn bạn đã gửi sẽ hiển thị tại đây."
                  className="py-8"
                />
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredSent.map((req) => (
                    <Card
                      key={req._id}
                      className="flex items-center justify-between gap-3 p-4"
                    >
                      <Link
                        to={`/profile/${req.to?.username || req.to?._id}`}
                        className="flex min-w-0 items-center gap-3"
                      >
                        <UserAvatar
                          type="sidebar"
                          name={req.to?.fullName ?? ""}
                          avatarUrl={req.to?.avatarUrl}
                        />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-foreground hover:text-primary transition-smooth">
                            {req.to?.fullName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Đang chờ phản hồi
                          </p>
                        </div>
                      </Link>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        loading={busyId === `cancel-${req._id}`}
                        onClick={() =>
                          runAction(`cancel-${req._id}`, () =>
                            cancelRequest(req._id),
                          )
                        }
                        className="shrink-0"
                      >
                        Thu hồi
                      </Button>
                    </Card>
                  ))}
                </div>
              )}
            </section>
          </div>
        )
      ) : null}

      {/* TAB 3: All Friends */}
      {activeTab === "friends" ? (
        friendsLoading && friends.length === 0 ? (
          <FriendGridSkeleton />
        ) : filteredFriends.length === 0 ? (
          <EmptyState
            icon={<Users className="size-6" />}
            title={keyword ? "Không tìm thấy bạn bè phù hợp" : "Chưa có bạn bè nào"}
            description={
              keyword
                ? "Thử tìm với tên hoặc @username khác."
                : "Chuyển sang tab Gợi ý để bắt đầu kết nối với mọi người."
            }
            action={
              !keyword ? (
                <Button
                  type="button"
                  onClick={() => setActiveTab("suggestions")}
                >
                  Khám phá gợi ý
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredFriends.map((f) => {
              const isOnline = onlineUsers.includes(f._id);
              return (
                <Card
                  key={f._id}
                  className="flex flex-col justify-between p-4 transition-smooth hover:border-primary/30"
                >
                  <Link
                    to={`/profile/${f.username || f._id}`}
                    className="flex items-center gap-3"
                  >
                    <div className="relative shrink-0">
                      <UserAvatar
                        type="sidebar"
                        name={f.fullName}
                        avatarUrl={f.avatarUrl}
                      />
                      <StatusBadge status={isOnline ? "online" : "offline"} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-foreground hover:text-primary transition-smooth">
                        {f.fullName}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {isOnline ? (
                          <span className="font-medium text-success">
                            Đang hoạt động
                          </span>
                        ) : f.username ? (
                          `@${f.username}`
                        ) : (
                          "Ngoại tuyến"
                        )}
                      </p>
                    </div>
                  </Link>

                  <div className="mt-4 flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleOpenChat(f)}
                      className="flex-1"
                    >
                      <MessageCircle className="size-4" aria-hidden="true" />
                      <span>Nhắn tin</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      title="Hủy kết bạn"
                      aria-label={`Hủy kết bạn với ${f.fullName}`}
                      onClick={() => setUnfriendTarget(f)}
                      className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <UserMinus className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : null}

      <ConfirmDialog
        open={Boolean(unfriendTarget)}
        onOpenChange={(open) => {
          if (!open) setUnfriendTarget(null);
        }}
        title={`Hủy kết bạn với ${unfriendTarget?.fullName ?? ""}?`}
        description="Bạn sẽ không thể nhắn tin trực tiếp cho đến khi hai bạn kết bạn trở lại."
        confirmLabel="Hủy kết bạn"
        loading={Boolean(busyId && unfriendTarget && busyId === `unfriend-${unfriendTarget._id}`)}
        onConfirm={async () => {
          if (!unfriendTarget) return;
          await runAction(`unfriend-${unfriendTarget._id}`, () =>
            unfriend(unfriendTarget._id),
          );
          setUnfriendTarget(null);
        }}
      />
    </div>
  );
};

export default FriendPage;
