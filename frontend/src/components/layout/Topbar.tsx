import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import {
  CalendarDays,
  Check,
  House,
  LogOut,
  MessageCircle,
  Monitor,
  Moon,
  Search,
  Settings,
  Sun,
  User as UserIcon,
  Users,
} from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import { useTheme, type ThemeMode } from "@/hooks/use-theme";
import { cn } from "@/lib/utils";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import UserAvatar from "../profile/UserAvatar";
import { NotificationPopover } from "./NotificationPopover";
import { QuickSearchModal } from "./QuickSearchModal";

const THEME_OPTIONS: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Sáng", icon: Sun },
  { value: "dark", label: "Tối", icon: Moon },
  { value: "system", label: "Hệ thống", icon: Monitor },
];

const Topbar = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [searchOpen, setSearchOpen] = useState(false);

  const requestCount = useFriendStore((s) => s.receivedRequests.length);
  const unreadChatCount = useChatStore((s) => {
    const uid = user?._id;
    if (!uid) return 0;
    return s.conversations.reduce(
      (sum, c) => sum + ((c.unreadCounts?.[uid] ?? 0) > 0 ? 1 : 0),
      0,
    );
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const navItems = [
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
  ];

  return (
    <>
      <header className="sticky top-0 z-30 h-[var(--topbar-height)] w-full border-b border-border bg-card/85 backdrop-blur-md">
        <div className="flex h-full w-full items-center justify-between gap-3 px-3 sm:px-5">
          {/* Brand + Quick Search */}
          <div className="flex items-center gap-3 sm:gap-5 min-w-0 flex-1">
            <Link
              to="/"
              className="flex shrink-0 items-center gap-2 rounded-lg focus-visible:ring-2 focus-visible:ring-ring outline-none"
            >
              <img
                src="/logo.png"
                alt="UITSocial"
                className="size-8 object-contain"
              />
              <span className="font-[family-name:var(--font-display)] text-lg font-bold tracking-tight text-foreground">
                UIT<span className="text-primary">Social</span>
              </span>
            </Link>

            {/* Desktop Search Trigger */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Mở tìm kiếm nhanh"
              className="hidden sm:flex h-9 w-full max-w-xs cursor-pointer items-center justify-between gap-2 rounded-full border border-border bg-muted/60 px-3.5 text-sm text-muted-foreground transition-smooth hover:border-border hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring outline-none"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">Tìm kiếm trên UITSocial...</span>
              </span>
              <kbd className="hidden lg:inline-flex items-center rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                Ctrl K
              </kbd>
            </button>
          </div>

          {/* Center Nav (Tablet & Desktop) */}
          <nav
            aria-label="Điều hướng thanh trên"
            className="hidden md:flex items-center gap-1"
          >
            {navItems.map(({ to, label, icon: Icon, badge, active }) => (
              <Link
                key={to}
                to={to}
                title={label}
                aria-label={badge > 0 ? `${label}, ${badge} mới` : label}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-10 w-16 items-center justify-center rounded-xl transition-smooth focus-visible:ring-2 focus-visible:ring-ring outline-none",
                  active
                    ? "bg-secondary text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="size-5" aria-hidden="true" />
                {badge > 0 ? (
                  <span className="absolute top-1 right-2.5 flex min-w-4 h-4 items-center justify-center rounded-full bg-engagement px-1 text-[10px] font-semibold text-white">
                    {badge > 9 ? "9+" : badge}
                  </span>
                ) : null}
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-1/2 h-0.5 w-7 -translate-x-1/2 rounded-full bg-primary"
                  />
                ) : null}
              </Link>
            ))}
          </nav>

          {/* Right Actions */}
          <div className="flex flex-1 items-center justify-end gap-1 sm:gap-1.5">
            {/* Mobile Search Icon */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setSearchOpen(true)}
              aria-label="Tìm kiếm"
              className="sm:hidden rounded-full text-muted-foreground hover:text-foreground"
            >
              <Search className="size-[19px]" aria-hidden="true" />
            </Button>

            <NotificationPopover />

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() =>
                setTheme(resolvedTheme === "dark" ? "light" : "dark")
              }
              aria-label={
                resolvedTheme === "dark"
                  ? "Chuyển sang giao diện sáng"
                  : "Chuyển sang giao diện tối"
              }
              title={
                resolvedTheme === "dark"
                  ? "Chuyển sang giao diện sáng"
                  : "Chuyển sang giao diện tối"
              }
              className="rounded-full text-muted-foreground hover:text-foreground"
            >
              {resolvedTheme === "dark" ? (
                <Sun className="size-[19px]" aria-hidden="true" />
              ) : (
                <Moon className="size-[19px]" aria-hidden="true" />
              )}
            </Button>

            {/* Profile Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Mở menu tài khoản"
                  className="ml-0.5 cursor-pointer rounded-full p-0.5 ring-offset-background transition-smooth hover:ring-2 hover:ring-border focus-visible:ring-2 focus-visible:ring-ring outline-none"
                >
                  <UserAvatar
                    type="topbar"
                    name={user?.fullName ?? ""}
                    avatarUrl={user?.avatarUrl}
                  />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-60">
                <DropdownMenuItem asChild>
                  <Link to="/profile" className="flex items-center gap-2.5 py-2">
                    <UserAvatar
                      type="chat"
                      name={user?.fullName ?? ""}
                      avatarUrl={user?.avatarUrl}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {user?.fullName || "Người dùng"}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        Xem hồ sơ cá nhân
                      </p>
                    </div>
                  </Link>
                </DropdownMenuItem>

                <DropdownMenuSeparator />

                <DropdownMenuItem asChild>
                  <Link to="/profile">
                    <UserIcon aria-hidden="true" />
                    <span>Trang cá nhân</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/settings">
                    <Settings aria-hidden="true" />
                    <span>Cài đặt &amp; Quyền riêng tư</span>
                  </Link>
                </DropdownMenuItem>

                <DropdownMenuSeparator />
                <DropdownMenuLabel>Giao diện</DropdownMenuLabel>
                {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
                  <DropdownMenuItem
                    key={value}
                    onSelect={() => setTheme(value)}
                    className="justify-between"
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="size-4" aria-hidden="true" />
                      <span>{label}</span>
                    </span>
                    {theme === value ? (
                      <Check className="size-4 text-primary" aria-hidden="true" />
                    ) : null}
                  </DropdownMenuItem>
                ))}

                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={async () => {
                    try {
                      await signOut();
                      navigate("/signin");
                    } catch (error) {
                      console.error(error);
                    }
                  }}
                >
                  <LogOut aria-hidden="true" />
                  <span>Đăng xuất</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      <QuickSearchModal open={searchOpen} onOpenChange={setSearchOpen} />
    </>
  );
};

export default Topbar;
