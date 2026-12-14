import { lazy, Suspense, useEffect } from "react";
import { Outlet, useLocation } from "react-router";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import { useNotificationStore } from "@/stores/useNotificationStore";
import { LeftNavRail } from "./LeftNavRail";
import { MobileBottomNav } from "./MobileBottomNav";
import Topbar from "./Topbar";

const FloatingChatDock = lazy(() => import("../chat/FloatingChatDock"));

const Layout = () => {
  const { pathname } = useLocation();
  const isChatRoute = pathname.startsWith("/chat");
  const fetchRequests = useFriendStore((s) => s.fetchRequests);
  const fetchConversations = useChatStore((s) => s.fetchConversations);
  const fetchNotifications = useNotificationStore((s) => s.fetchNotifications);

  useEffect(() => {
    fetchRequests();
    fetchConversations();
    fetchNotifications();
  }, [fetchRequests, fetchConversations, fetchNotifications]);

  return (
    <div className="flex min-h-dvh w-full flex-col bg-background text-foreground">
      <Topbar />

      {isChatRoute ? (
        <main className="flex flex-1 flex-col min-h-0">
          <Outlet />
        </main>
      ) : (
        <div className="flex w-full flex-1">
          <LeftNavRail />
          <main className="min-w-0 flex-1 pb-20 md:pb-8">
            <Outlet />
          </main>
        </div>
      )}

      {!isChatRoute ? (
        <Suspense fallback={null}>
          <FloatingChatDock />
        </Suspense>
      ) : null}

      <MobileBottomNav />
    </div>
  );
};

export default Layout;
