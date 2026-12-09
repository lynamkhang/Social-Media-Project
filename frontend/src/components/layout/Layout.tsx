import { useEffect } from "react";
import { Outlet, useLocation } from "react-router";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import { LeftNavRail } from "./LeftNavRail";
import { MobileBottomNav } from "./MobileBottomNav";
import Topbar from "./Topbar";

const Layout = () => {
  const { pathname } = useLocation();
  const isChatRoute = pathname.startsWith("/chat");
  const fetchRequests = useFriendStore((s) => s.fetchRequests);
  const fetchConversations = useChatStore((s) => s.fetchConversations);

  useEffect(() => {
    fetchRequests();
    fetchConversations();
  }, [fetchRequests, fetchConversations]);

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

      <MobileBottomNav />
    </div>
  );
};

export default Layout;
