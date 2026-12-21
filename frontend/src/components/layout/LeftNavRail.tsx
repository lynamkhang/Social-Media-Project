import { Link, useLocation } from "react-router";
import { CalendarDays, House, MessageCircle, User, Users } from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import { cn } from "@/lib/utils";
import UserAvatar from "../profile/UserAvatar";

export function LeftNavRail() {
  const { pathname } = useLocation();
  const user = useAuthStore((s) => s.user);
  const requestCount = useFriendStore((s) => s.receivedRequests.length);
  const unreadChatCount = useChatStore((s) => {
    const uid = user?._id;
    if (!uid) return 0;
    return s.conversations.reduce(
      (sum, c) => sum + ((c.unreadCounts?.[uid] ?? 0) > 0 ? 1 : 0),
      0,
    );
  });

  const navItems = [
    { to: "/", label: "Trang chủ", icon: House, badge: 0, match: pathname === "/" },
    {
      to: "/friends",
      label: "Bạn bè",
      icon: Users,
      badge: requestCount,
      match: pathname.startsWith("/friends"),
    },
    {
      to: "/chat",
      label: "Tin nhắn",
      icon: MessageCircle,
      badge: unreadChatCount,
      match: pathname.startsWith("/chat"),
    },
    {
      to: "/schedule",
      label: "Lịch học",
      icon: CalendarDays,
      badge: 0,
      match: pathname.startsWith("/schedule"),
    },
    {
      to: "/profile",
      label: "Hồ sơ cá nhân",
      icon: User,
      badge: 0,
      match: pathname === "/profile",
    },
  ];

  return (
    <aside
      aria-label="Điều hướng chính"
      className="hidden lg:flex w-64 xl:w-72 shrink-0 flex-col justify-between sticky top-[var(--topbar-height)] h-[calc(100dvh-var(--topbar-height))] border-r border-border bg-card/60 px-4 py-5"
    >
      <nav className="space-y-1.5">
        {navItems.map(({ to, label, icon: Icon, badge, match }) => (
          <Link
            key={to}
            to={to}
            aria-current={match ? "page" : undefined}
            className={cn(
              "flex items-center justify-between rounded-xl px-4 py-3 text-[15px] font-medium transition-smooth",
              match
                ? "bg-secondary text-secondary-foreground font-semibold"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <span className="flex items-center gap-3.5">
              <Icon
                className={cn("size-[22px]", match && "text-primary")}
                aria-hidden="true"
              />
              <span>{label}</span>
            </span>
            {badge > 0 ? (
              <span className="flex min-w-5 h-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground">
                {badge > 9 ? "9+" : badge}
              </span>
            ) : null}
          </Link>
        ))}
      </nav>

      {user ? (
        <Link
          to="/profile"
          className="flex items-center gap-3 rounded-xl border border-border bg-card p-3 transition-smooth hover:bg-muted/60"
        >
          <UserAvatar
            type="card"
            name={user.fullName}
            avatarUrl={user.avatarUrl}
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold text-foreground">
              {user.fullName}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              @{user.username}
            </p>
          </div>
        </Link>
      ) : null}
    </aside>
  );
}
