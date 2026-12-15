import { AppSidebar, ChatSidebarProvider } from "@/components/ui/app-sidebar";
import ChatWindowLayout from "@/components/chat/ChatWindowLayout";

const ChatPage = () => {
  return (
    <ChatSidebarProvider>
      <div className="flex h-[calc(100dvh-var(--topbar-height))] w-full min-h-0 overflow-hidden bg-background">
        <AppSidebar />
        <div className="flex flex-1 min-h-0 w-full p-0 md:p-2.5 overflow-hidden">
          <ChatWindowLayout />
        </div>
      </div>
    </ChatSidebarProvider>
  );
};

export default ChatPage;
