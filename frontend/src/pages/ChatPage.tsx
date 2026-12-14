import { AppSidebar } from "@/components/ui/app-sidebar";
import ChatWindowLayout from "@/components/chat/ChatWindowLayout";
import { SidebarProvider } from "@/components/ui/sidebar";

const ChatPage = () => {
  return (
    <SidebarProvider className="h-[calc(100dvh-var(--topbar-height))] min-h-0 overflow-hidden bg-background">
      <AppSidebar />
      <div className="flex flex-1 min-h-0 w-full p-0 md:p-2.5 overflow-hidden">
        <ChatWindowLayout />
      </div>
    </SidebarProvider>
  );
};

export default ChatPage;
