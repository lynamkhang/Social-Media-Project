import { Link, useLocation } from "react-router";
import { CalendarDays, House, MessageCircle, User, Users } from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import { cn } from "@/lib/utils";

export function MobileBottomNav() {
  const { pathname } = useLocation();
  const userId = useAuthStore((s) => s.user?._id);
  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const requestCount = useFriendStore((s) => s.receivedRequests.length);
  const unreadChatCount = useChatStore((s) => {
    if (!userId) return 0;
    return s.conversations.reduce(
      (sum, c) => sum + ((c.unreadCounts?.[userId] ?? 0) > 0 ? 1 : 0),
      0,
    );
  });

  // Hide mobile bottom nav while actively typing inside a chat thread so it never covers MessageInput
  if (pathname.startsWith("/chat") && activeConversationId) return null;

  const items = [
    { to: "/", label: "Trang chủ", icon: House, badge: 0, active: pathname === "/" },
    {
      to: "/friends",
      label: "Bạn bè",
      icon: Users,
      badge: requestCount,
      active: pathname.startsWith("/friends"),
    },
    {
      to: "/chat",
      label: "Tin nhắn",
      icon: MessageCircle,
      badge: unreadChatCount,
      active: pathname.startsWith("/chat"),
    },
    {
      to: "/schedule",
      label: "Lịch học",
      icon: CalendarDays,
      badge: 0,
      active: pathname.startsWith("/schedule"),
    },
    {
      to: "/profile",
      label: "Hồ sơ",
      icon: User,
      badge: 0,
      active: pathname.startsWith("/profile"),
    },
  ];

  return (
    <nav
      aria-label="Điều hướng di động"
      className="md:hidden fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid h-14 grid-cols-5">
        {items.map(({ to, label, icon: Icon, badge, active }) => (
          <Link
            key={to}
            to={to}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-smooth",
              active ? "text-primary" : "text-muted-foreground",
            )}
          >
            <span className="relative">
              <Icon className="size-5" aria-hidden="true" />
              {badge > 0 ? (
                <span className="absolute -top-1.5 -right-2 flex min-w-4 h-4 items-center justify-center rounded-full bg-engagement px-1 text-[9px] font-semibold text-white">
                  {badge > 9 ? "9+" : badge}
                </span>
              ) : null}
            </span>
            <span>{label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
